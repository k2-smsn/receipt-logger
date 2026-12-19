import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNode } from './helpers.mjs';

const executionFailure = {
  execution: {
    id: '231',
    url: 'http://localhost:5678/workflow/RcptLogMain00001/executions/231',
    mode: 'trigger',
    lastNodeExecuted: 'Append to sheet',
    error: {
      message: 'The caller does not have permission',
      stack: 'Error: The caller does not have permission\n    at secret/internal/path.js:1:1',
      node: { name: 'Append to sheet' },
    },
  },
  workflow: { id: 'RcptLogMain00001', name: 'receipt-logger' },
};

async function notice(failure) {
  const [result] = await runNode('error-notifier', 'Build notice', { items: [failure] });
  return result;
}

test('names the workflow, node, error, and execution link', async () => {
  const { subject, body } = await notice(executionFailure);
  assert.equal(subject, 'n8n failure: receipt-logger');
  assert.match(body, /^Workflow: receipt-logger$/m);
  assert.match(body, /^Failed node: Append to sheet$/m);
  assert.match(body, /^Error: The caller does not have permission$/m);
  assert.match(body, /^Execution: http:\/\/localhost:5678\/workflow\/RcptLogMain00001\/executions\/231$/m);
});

test('never includes the stack trace', async () => {
  const { body } = await notice(executionFailure);
  assert.ok(!body.includes('secret/internal/path.js'));
});

test('shortens a long error message that could quote receipt data', async () => {
  const failure = structuredClone(executionFailure);
  failure.execution.error.message = `Invalid row: ${'Hollow Lantern 499.95 PHP '.repeat(40)}`;
  const { body } = await notice(failure);
  const errorLine = body.split('\n').find((line) => line.startsWith('Error: '));
  assert.ok(errorLine.length <= 'Error: '.length + 300);
  assert.ok(errorLine.endsWith('...'));
});

test('keeps each value on one line', async () => {
  const failure = structuredClone(executionFailure);
  failure.workflow.name = 'receipt-logger\r\nBcc: someone@example.com';
  const { subject } = await notice(failure);
  assert.ok(!/[\r\n]/.test(subject));
});

test('handles a trigger failure that has no execution', async () => {
  const { body } = await notice({ trigger: { error: { message: 'Token expired' }, mode: 'trigger' }, workflow: { name: 'receipt-logger' } });
  assert.match(body, /^Error: Token expired$/m);
  assert.match(body, /^Execution: not saved, see the executions list$/m);
});
