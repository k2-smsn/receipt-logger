// BUILD NOTICE
// Writes the failure notice from the Error Trigger output. It names the workflow, the failing node, the error
// message, and the execution link. It never includes email bodies, receipt fields, or stack traces, and the error
// message is shortened, because some node errors quote the data they failed on.

const MAX_MESSAGE_LENGTH = 300;

const failure = $input.first().json;

return [{ json: { subject: buildSubject(failure), body: buildBody(failure) } }];

function buildSubject(data) {
  return `n8n failure: ${singleLine(data.workflow?.name ?? 'unknown workflow', 100)}`;
}

function buildBody(data) {
  const execution = data.execution ?? {};
  const error = execution.error ?? data.trigger?.error ?? {};
  return [
    `Workflow: ${singleLine(data.workflow?.name ?? 'unknown', 100)}`,
    `Failed node: ${singleLine(error.node?.name ?? execution.lastNodeExecuted ?? 'unknown', 100)}`,
    `Error: ${singleLine(error.message ?? 'no message', MAX_MESSAGE_LENGTH)}`,
    `Execution: ${execution.url ?? 'not saved, see the executions list'}`,
    `Execution ID: ${execution.id ?? 'none'}`,
    `Mode: ${execution.mode ?? data.trigger?.mode ?? 'unknown'}`,
    '',
    'Open the execution to see the details. Receipts are deduplicated by Gmail message ID, so retrying the failed',
    'execution from the executions list never adds a row twice.',
  ].join('\n');
}

function singleLine(value, maxLength) {
  const text = String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}
