// Ledgers and tails as they exist on disk.
import { test } from 'node:test';
import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ledger, scanLedger } from '../src/core.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const dir = () => mkdtempSync(join(tmpdir(), 'jeviter-'));
const rows = () => {
  const l = new Ledger('f');
  l.book({}, {}, 'seed'); l.book({}, {}, 'event');
  return l.entries.map((e) => ({ body: e.body, hash: e.hash.toString(16).padStart(16, '0') }));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('Ledger.verify accepts entries read back from JSONL', () => {
  const l = new Ledger();
  l.entries = JSON.parse(JSON.stringify(rows()));
  assert.equal(l.verify(), true);
  l.entries[1].hash = '0'.repeat(16);
  assert.equal(l.verify(), false);
});

test('a row with no hash is a broken chain, not a crash', () => {
  const [a] = rows();
  assert.equal(scanLedger([{ body: a.body }]).brokenAt, 0);
});

test('the CLI refuses to append to a torn ledger', () => {
  const d = dir(), led = join(d, 'l.jsonl'), log = join(d, 'a.log');
  writeFileSync(log, 'x\n');
  const torn = rows().map((r) => JSON.stringify(r)).join('\n') + '\n{"body":"{';
  writeFileSync(led, torn);
  const r = spawnSync(process.execPath, [CLI, 'tail', log, '--ledger', led], { timeout: 5000 });
  assert.equal(r.status, 2);
  assert.equal(readFileSync(led, 'utf8'), torn);
});

test('tail holds a half-written line until its newline arrives', async () => {
  const log = join(dir(), 'a.log');
  writeFileSync(log, 'hello world\n');
  const child = spawn(process.execPath, [CLI, 'tail', log]);
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  try {
    await sleep(600);
    appendFileSync(log, 'ERR');
    await sleep(600);
    appendFileSync(log, 'OR 999 777 555\n');
    for (let i = 0; i < 50 && !out.includes('555'); i++) await sleep(100);
    assert.match(out, /\] ERROR 999 777 555/);
    assert.doesNotMatch(out, /\] ERR\n/);
  } finally { child.kill(); }
});

test('the bin entry starts with a shebang', () => {
  assert.match(readFileSync(CLI, 'utf8'), /^#!\/usr\/bin\/env node\n/);
});
