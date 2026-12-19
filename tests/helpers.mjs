// TEST HELPERS
// Runs a Code node by workflow and node name, exactly as it is embedded in the workflow file, and builds replies in
// the shape of the Gemini `generateContent` response.

import { loadNodeCode } from '../scripts/lib/code-nodes.mjs';
import { runCodeNode } from '../scripts/lib/run-code-node.mjs';

export function runNode(workflowName, nodeName, options) {
  return runCodeNode(loadNodeCode(workflowName, nodeName), options);
}

export function geminiReply(value, finishReason = 'STOP') {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason }] };
}
