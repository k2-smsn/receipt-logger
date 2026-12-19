// CODE NODE SOURCES
// Each Code node in `workflows/<workflow>.json` keeps its JavaScript in `src/<workflow>/<node-slug>.js`, where the
// slug is the node name in lowercase with every run of other characters replaced by a dash. The extraction prompt
// lives in `prompts/gemini-extract.txt` and is embedded into the source that asks for it.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const PROMPT_FILE = path.join(ROOT, 'prompts', 'gemini-extract.txt');
const PROMPT_TOKEN = '__PROMPT_TEMPLATE__';
const PROMPT_VERSION_TOKEN = '__PROMPT_VERSION__';
const VERSION_LINE = /^# prompt-version: (\d+)\n/;

export function loadNodeCode(workflowName, nodeName) {
  const source = readSource(nodeSourcePath(workflowName, nodeName));
  return embedPrompt(source);
}

export function nodeSourcePath(workflowName, nodeName) {
  return path.join(ROOT, 'src', workflowName, `${slugify(nodeName)}.js`);
}

export function slugify(nodeName) {
  return nodeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function readPrompt() {
  const raw = readSource(PROMPT_FILE);
  return { version: parsePromptVersion(raw), text: raw.replace(VERSION_LINE, '').trim() };
}

function readSource(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// A function replacement keeps `$&` and similar sequences in the prompt from being read as replacement patterns.
function embedPrompt(source) {
  if (!source.includes(PROMPT_TOKEN)) return source;
  const prompt = readPrompt();
  return source
    .replace(PROMPT_TOKEN, () => JSON.stringify(prompt.text))
    .replace(PROMPT_VERSION_TOKEN, () => String(prompt.version));
}

function parsePromptVersion(raw) {
  const match = VERSION_LINE.exec(raw);
  if (!match) throw new Error(`${path.relative(ROOT, PROMPT_FILE)} must start with "# prompt-version: <number>"`);
  return Number(match[1]);
}
