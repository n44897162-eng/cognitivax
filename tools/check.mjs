#!/usr/bin/env node
/* Static checks for the single-file app.
 *
 * There is no build step and no test runner, so the things that can actually
 * break silently are: the inline script stops parsing, the difficulty data
 * drifts outside the range the filter offers, or the page starts depending on a
 * file that is not in the repo. Each of those has bitten this project before.
 *
 *   node tools/check.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const failures = [];
let checks = 0;

function ok(label, cond, detail) {
  checks++;
  if (!cond) failures.push(label + (detail === undefined ? '' : ` -> ${detail}`));
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${cond || detail === undefined ? '' : ` -> ${detail}`}`);
}

const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');

/* ---- 1. exactly one inline script, and it must parse ---- */
const scripts = html.match(/<script\b[^>]*>/g) ?? [];
ok('exactly one <script> tag', scripts.length === 1, scripts.length);
ok('no external script src', !/<script[^>]+src=/.test(html));

const match = html.match(/<script>([\s\S]*)<\/script>/);
ok('inline script block found', Boolean(match));
if (match) {
  try {
    /* Compiling without running: catches syntax errors only. */
    new Function(match[1]);
    ok('inline script parses', true);
  } catch (error) {
    ok('inline script parses', false, error.message);
  }
}

/* ---- 2. no external resources (the app must stay one offline file) ---- */
const external = html.match(/(?:src|href)\s*=\s*"(?!data:|#)[a-z]+:\/\//i) ?? [];
ok('no external src/href', external.length === 0, external.join(' '));

/* ---- 3. difficulty values must fall inside the filter's range ----
   The train view offers 全部 / ★ / ★★ / ★★★ (0-3) and filters with
   q.dif === S.diff, so a question tagged outside 1..3 is unreachable under any
   specific level and the star row can overflow. */
const diffs = [...html.matchAll(/dif:(\d+)\}/g)].map((m) => Number(m[1]));
ok('question bank is not empty', diffs.length > 0, diffs.length);
const outOfRange = diffs.filter((d) => d < 1 || d > 3);
ok('every dif is within 1..3', outOfRange.length === 0, `${outOfRange.length} out of range`);
const filterLevels = [...html.matchAll(/data-d="(\d)"/g)].map((m) => Number(m[1]));
ok('filter offers levels 1..3', [1, 2, 3].every((n) => filterLevels.includes(n)), filterLevels.join(','));

/* ---- 4. localStorage must be guarded ----
   localStorage throws in private mode and on an opaque origin. Verify every
   access sits inside a try/catch rather than a bare statement. */
const script = match ? match[1] : '';
const unguarded = script.split('\n')
  .map((line) => line.trim())
  .filter((line) => !line.startsWith('//') && !line.startsWith('*') && !line.startsWith('/*'))
  .filter((line) => /localStorage\./.test(line))
  .filter((line) => !/try\s*\{|catch\s*\(/.test(line));
ok('localStorage accesses look guarded', unguarded.length === 0, unguarded.map((l) => l.trim()).join(' | '));

console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
