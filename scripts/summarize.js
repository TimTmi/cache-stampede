// `npm run summarize -- results/<dir>`: rebuilds summary.json + summary.md from the raw logs,
// without Docker (contract §8). With no argument, uses the newest folder under results/.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize, toJson, toMarkdown } from '../harness/summary.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN_FILE = /^run-\d+-(baseline|lock)\.jsonl$/;

function newestResultsDir() {
  const dirs = readdirSync(path.join(ROOT, 'results'), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name).sort();
  if (!dirs.length) throw new Error('no folders under results/');
  return path.join(ROOT, 'results', dirs.at(-1));
}

const dir = path.resolve(process.argv[2] ?? newestResultsDir());
const meta = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8'));
const lines = readdirSync(dir).filter((f) => RUN_FILE.test(f)).sort().flatMap((f) =>
  readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((text, i) => {
    try { return JSON.parse(text); } catch { throw new Error(`${f}:${i + 1} is not valid JSON`); }
  }));

const summary = summarize(meta, lines);
const md = toMarkdown(summary, path.relative(ROOT, dir));
writeFileSync(path.join(dir, 'summary.json'), toJson(summary));
writeFileSync(path.join(dir, 'summary.md'), md);
console.log(md);
