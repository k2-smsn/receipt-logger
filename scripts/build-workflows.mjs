// BUILD WORKFLOWS
// Writes the JavaScript of every Code node, and the extraction prompt, from `src/` and `prompts/` into the workflow
// files in `workflows/`. The workflow files stay directly importable into n8n, and the sources stay testable.
// Usage: `node scripts/build-workflows.mjs` rewrites the workflow files.
// `node scripts/build-workflows.mjs --check` changes nothing and fails when a workflow file is out of date or a
// source file belongs to no Code node.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, loadNodeCode, nodeSourcePath } from './lib/code-nodes.mjs';

const WORKFLOW_DIR = path.join(ROOT, 'workflows');
const SOURCE_DIR = path.join(ROOT, 'src');
const CODE_NODE_TYPE = 'n8n-nodes-base.code';

export function buildWorkflows() {
  const workflows = listWorkflowFiles().map(renderWorkflow);
  const orphans = findOrphanSources(workflows);
  return { workflows, orphans };
}

function listWorkflowFiles() {
  return readdirSync(WORKFLOW_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => path.join(WORKFLOW_DIR, name));
}

function renderWorkflow(file) {
  const current = readFileSync(file, 'utf8');
  const workflow = JSON.parse(current);
  const workflowName = path.basename(file, '.json');
  const codeNodes = workflow.nodes.filter((node) => node.type === CODE_NODE_TYPE);
  for (const node of codeNodes) node.parameters.jsCode = loadNodeCode(workflowName, node.name);
  return {
    file,
    current,
    rendered: `${JSON.stringify(workflow, null, 2)}\n`,
    sources: codeNodes.map((node) => nodeSourcePath(workflowName, node.name)),
  };
}

function findOrphanSources(workflows) {
  const used = new Set(workflows.flatMap((workflow) => workflow.sources));
  return listSourceFiles().filter((file) => !used.has(file));
}

function listSourceFiles() {
  return readdirSync(SOURCE_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => readdirSync(path.join(SOURCE_DIR, entry.name))
      .filter((name) => name.endsWith('.js'))
      .map((name) => path.join(SOURCE_DIR, entry.name, name)));
}

function writeWorkflows(workflows) {
  for (const workflow of workflows.filter((entry) => entry.rendered !== entry.current)) {
    writeFileSync(workflow.file, workflow.rendered);
    console.log(`updated ${relative(workflow.file)}`);
  }
}

function reportStale(workflows) {
  const stale = workflows.filter((entry) => entry.rendered !== entry.current);
  for (const workflow of stale) console.error(`out of date: ${relative(workflow.file)}, run npm run build`);
  return stale.length;
}

function reportOrphans(orphans) {
  for (const file of orphans) console.error(`no Code node uses ${relative(file)}`);
  return orphans.length;
}

function relative(file) {
  return path.relative(ROOT, file).replaceAll('\\', '/');
}

function main(args) {
  const { workflows, orphans } = buildWorkflows();
  const problems = reportOrphans(orphans) + (args.includes('--check') ? reportStale(workflows) : 0);
  if (!args.includes('--check') && problems === 0) writeWorkflows(workflows);
  if (problems > 0) process.exitCode = 1;
  else if (args.includes('--check')) console.log('workflows are up to date');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
