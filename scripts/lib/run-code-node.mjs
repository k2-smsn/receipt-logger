// CODE NODE RUNNER
// Runs the JavaScript of an n8n Code node, in "Run Once for All Items" mode, inside a fresh V8 context. The context
// holds only what the n8n task runner offers these nodes: `$input`, `$('Node name')`, and the standard JavaScript
// built-ins. Node.js globals such as `require`, `process`, and `Buffer` are absent, so code that would fail inside
// n8n also fails here.

import vm from 'node:vm';

const TIMEOUT_MS = 5000;

export async function runCodeNode(code, { items = [], nodes = {}, now } = {}) {
  const context = createContext(items, nodes);
  if (now !== undefined) freezeClock(context, now);
  const result = await vm.runInContext(wrapAsFunction(code), context, { timeout: TIMEOUT_MS });
  return toJsonItems(result);
}

function createContext(items, nodes) {
  return vm.createContext({
    $input: createInput(items),
    $: createNodeLookup(nodes),
    console: { log() {}, warn() {}, error() {} },
  });
}

function createInput(items) {
  const wrapped = () => items.map((json) => ({ json: structuredClone(json) }));
  return { all: wrapped, first: () => wrapped()[0], last: () => wrapped().at(-1) };
}

// A node with several outputs, such as an IF node, is given as an array of outputs, each an array of items.
// A node with one output is given as a plain array of items.
function createNodeLookup(nodes) {
  return (name) => {
    if (!(name in nodes)) throw new Error(`Referenced node "${name}" has not run`);
    const outputs = Array.isArray(nodes[name][0]) ? nodes[name] : [nodes[name]];
    return { all: (branchIndex = 0) => (outputs[branchIndex] ?? []).map((json) => ({ json: structuredClone(json) })) };
  };
}

// Replaces `Date` inside the context so that `new Date()` and `Date.now()` return a fixed instant.
function freezeClock(context, now) {
  context.__fixedNow = new Date(now).getTime();
  vm.runInContext(
    `{
      const RealDate = Date;
      const fixedNow = __fixedNow;
      globalThis.Date = class extends RealDate {
        constructor(...args) { if (args.length === 0) super(fixedNow); else super(...args); }
        static now() { return fixedNow; }
      };
      delete globalThis.__fixedNow;
    }`,
    context,
  );
}

function wrapAsFunction(code) {
  return `(async () => {\n${code}\n})()`;
}

// The n8n engine expects an array of `{ json }` objects. The JSON round trip also drops values n8n could not store.
function toJsonItems(result) {
  if (!Array.isArray(result)) throw new Error('A Code node must return an array of items');
  return result.map((item, index) => {
    if (!item || typeof item.json !== 'object' || item.json === null) {
      throw new Error(`Item ${index} returned by the Code node has no json object`);
    }
    return JSON.parse(JSON.stringify(item.json));
  });
}
