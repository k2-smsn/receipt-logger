// VERIFY NODES
// Checks every node in `workflows/*.json` against the node definitions of a real n8n release: the node type and
// version exist, every parameter is one the node shows for these settings, no required parameter is missing, and
// each IF node gives the expected branch for true, false, and missing values.
// Run it after changing the n8n version in `docker-compose.yml`. The n8n packages are installed without saving, so
// the project keeps no dependencies:
// `npm install --no-save --ignore-scripts n8n-workflow@<v> n8n-nodes-base@<v> n8n-core@<v>`
// then `node scripts/verify-nodes.cjs`. The versions of `n8n-workflow` and `n8n-core` are listed in
// `npm view n8n@<v> dependencies`.

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const NODE_FILES = {
  'n8n-nodes-base.code': 'Code/Code.node.js',
  'n8n-nodes-base.errorTrigger': 'ErrorTrigger/ErrorTrigger.node.js',
  'n8n-nodes-base.gmail': 'Google/Gmail/Gmail.node.js',
  'n8n-nodes-base.gmailTrigger': 'Google/Gmail/GmailTrigger.node.js',
  'n8n-nodes-base.googleSheets': 'Google/Sheet/GoogleSheets.node.js',
  'n8n-nodes-base.httpRequest': 'HttpRequest/HttpRequest.node.js',
  'n8n-nodes-base.if': 'If/If.node.js',
  'n8n-nodes-base.scheduleTrigger': 'Schedule/ScheduleTrigger.node.js',
};
// Each case gives the values the IF conditions resolve to, in order, and the branch expected.
const IF_CASES = [
  [[true, true], true], [[true, false], false], [[false, true], false], [[undefined, undefined], false],
];

function verifyNodes() {
  const n8n = loadN8n();
  const findings = listWorkflowFiles().flatMap((file) => verifyWorkflow(file, n8n));
  for (const finding of findings) console.log(finding);
  console.log(findings.length === 0 ? `All nodes match n8n-nodes-base ${n8n.version}.` : `${findings.length} problems found.`);
  return findings.length === 0;
}

function loadN8n() {
  try {
    const { NodeHelpers } = require('n8n-workflow');
    const { executeFilter } = require('n8n-workflow/dist/cjs/node-parameters/filter-parameter.js');
    const { commonPollingParameters } = require('n8n-core/dist/nodes-loader/constants.js');
    const base = path.dirname(require.resolve('n8n-nodes-base/package.json'));
    const version = require('n8n-nodes-base/package.json').version;
    return { NodeHelpers, executeFilter, commonPollingParameters, base, version };
  } catch {
    throw new Error('n8n packages not found. Install them first, see the comment at the top of this file.');
  }
}

function listWorkflowFiles() {
  const dir = path.join(ROOT, 'workflows');
  return fs.readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => path.join(dir, name));
}

function verifyWorkflow(file, n8n) {
  const workflow = JSON.parse(fs.readFileSync(file, 'utf8'));
  return workflow.nodes.flatMap((node) => verifyNode(node, n8n).map((problem) => `${workflow.name} / ${node.name}: ${problem}`));
}

function verifyNode(node, n8n) {
  let nodeType;
  try {
    nodeType = loadNodeType(node, n8n);
  } catch (error) {
    return [error.message];
  }
  if (!nodeType) return [`node type ${node.type} is not covered by this check`];
  const description = withPollingParameters(nodeType.description, n8n);
  return [
    ...checkVersion(node, description),
    ...checkParameters(node, description, n8n),
    ...(node.type === 'n8n-nodes-base.if' ? checkIfBranches(node, n8n) : []),
  ];
}

function loadNodeType(node, n8n) {
  const file = NODE_FILES[node.type];
  if (!file) return null;
  const NodeClass = Object.values(require(path.join(n8n.base, 'dist', 'nodes', file))).find((value) => typeof value === 'function');
  const instance = new NodeClass();
  return instance.getNodeType ? instance.getNodeType(node.typeVersion) : instance;
}

// The n8n engine adds the poll schedule to every polling node when it loads the node, so the schedule is not in
// the node's own file.
function withPollingParameters(description, n8n) {
  if (!description.polling || description.properties.some((property) => property.name === 'pollTimes')) return description;
  return { ...description, properties: [...n8n.commonPollingParameters, ...description.properties] };
}

function checkVersion(node, description) {
  const versions = [].concat(description.version);
  return versions.includes(node.typeVersion) ? [] : [`version ${node.typeVersion} not in ${versions.join(', ')}`];
}

// With defaults included, every parameter the node shows for these settings is present, so a missing key is a
// parameter the node does not have or hides for these settings.
function checkParameters(node, description, n8n) {
  const resolved = n8n.NodeHelpers.getNodeParameters(description.properties, node.parameters, true, false, node, description);
  const issues = n8n.NodeHelpers.getNodeParametersIssues(description.properties, { ...node, parameters: resolved }, description);
  return [
    ...findDroppedKeys(node.parameters, resolved, '').map((key) => `parameter ${key} is unknown or hidden`),
    ...Object.keys(issues?.parameters ?? {}).map((key) => `parameter ${key} has an issue: ${issues.parameters[key].join(' ')}`),
  ];
}

function findDroppedKeys(given, resolved, prefix) {
  return Object.entries(given).flatMap(([key, value]) => {
    if (!resolved || !(key in resolved)) return [`${prefix}${key}`];
    const isNested = value && typeof value === 'object' && !Array.isArray(value) && !value.__rl;
    return isNested ? findDroppedKeys(value, resolved[key], `${prefix}${key}.`) : [];
  });
}

function checkIfBranches(node, n8n) {
  const conditions = node.parameters.conditions;
  return IF_CASES
    .map(([values, expected]) => ({ values, expected, actual: evaluateIf(conditions, values, n8n) }))
    .filter((result) => result.actual !== (conditions.conditions.length === 1 ? result.values[0] === true : result.expected))
    .map((result) => `IF gives ${result.actual} for ${JSON.stringify(result.values)}`);
}

function evaluateIf(conditions, values, n8n) {
  const resolved = { ...conditions, conditions: conditions.conditions.map((condition, index) => ({ ...condition, leftValue: values[index] })) };
  try {
    return n8n.executeFilter(resolved, { itemIndex: 0 });
  } catch (error) {
    return `an error (${error.message})`;
  }
}

try {
  process.exitCode = verifyNodes() ? 0 : 1;
} catch (error) {
  console.error(`verify-nodes: ${error.message}`);
  process.exitCode = 2;
}
