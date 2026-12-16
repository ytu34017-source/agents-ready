import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createProject, createTempDir } from '../test-support/helpers.js';

const CLI_PATH = fileURLToPath(new URL('../src/cli.js', import.meta.url));

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
}

function createNodeProject(t) {
  return createProject(t, {
    'package.json': JSON.stringify({
      name: 'cli-demo',
      description: 'CLI smoke test.',
      scripts: { build: 'tsc', test: 'node --test', lint: 'eslint .' },
    }),
  });
}

test('--help and --version print useful output', () => {
  const help = run(['--help'], process.cwd());
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /agents-ready init/);

  const version = run(['--version'], process.cwd());
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^\d+\.\d+\.\d+\n$/);

  const initHelp = run(['init', '--help'], process.cwd());
  assert.equal(initHelp.status, 0);
  assert.match(initHelp.stdout, /Create an AGENTS\.md/);
});

test('unknown commands and options exit with code 2', () => {
  const unknown = run(['frobnicate'], process.cwd());
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown command: frobnicate/);

  const option = run(['init', '--json'], process.cwd());
  assert.equal(option.status, 2);
  assert.match(option.stderr, /--json is only valid for "check"/);

  const extra = run(['check', 'a', 'b'], process.cwd());
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /Unexpected argument: b/);
});

test('init creates AGENTS.md and refuses to overwrite without --force', (t) => {
  const root = createNodeProject(t);
  const agentsPath = path.join(root, 'AGENTS.md');

  const first = run(['init'], root);
  assert.equal(first.status, 0);
  assert.match(first.stdout, /Created AGENTS\.md/);
  const generated = fs.readFileSync(agentsPath, 'utf8');
  assert.match(generated, /# AGENTS\.md/);

  fs.writeFileSync(agentsPath, '# custom\n');
  const second = run(['init'], root);
  assert.equal(second.status, 1);
  assert.match(second.stderr, /already exists/);
  assert.equal(fs.readFileSync(agentsPath, 'utf8'), '# custom\n');

  const forced = run(['init', '--force'], root);
  assert.equal(forced.status, 0);
  assert.match(fs.readFileSync(agentsPath, 'utf8'), /# AGENTS\.md/);
});

test('init --dry-run prints the document without writing', (t) => {
  const root = createTempDir(t);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'dry-demo' }));

  const result = run(['init', '--dry-run'], root);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /# AGENTS\.md/);
  assert.doesNotMatch(result.stdout, /Created AGENTS\.md/);
  assert.equal(fs.existsSync(path.join(root, 'AGENTS.md')), false);
});

test('sync refreshes only the managed block and preserves project notes', (t) => {
  const root = createNodeProject(t);
  assert.equal(run(['init'], root).status, 0);
  const agentsPath = path.join(root, 'AGENTS.md');
  const original = fs.readFileSync(agentsPath, 'utf8');
  const stale = original.replace('`cli-demo`', '`old-name`');
  assert.notEqual(stale, original);
  fs.writeFileSync(agentsPath, `${stale}\n## Project-specific notes\n\nKeep me.\n`);

  const result = run(['sync'], root);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Updated the managed block/);
  const synced = fs.readFileSync(agentsPath, 'utf8');
  assert.match(synced, /`cli-demo`/);
  assert.doesNotMatch(synced, /`old-name`/);
  assert.match(synced, /Keep me\./);

  const again = run(['sync'], root);
  assert.equal(again.status, 0);
  assert.match(again.stdout, /already up to date/);
});

test('sync reports missing files and malformed markers', (t) => {
  const root = createNodeProject(t);

  const missing = run(['sync'], root);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /AGENTS\.md not found/);

  fs.writeFileSync(path.join(root, 'AGENTS.md'), '<!-- agents-ready:start -->\nno end\n');
  const malformed = run(['sync'], root);
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /Expected exactly one/);
});

test('check passes on a generated file and prints JSON on request', (t) => {
  const root = createNodeProject(t);
  assert.equal(run(['init'], root).status, 0);

  const text = run(['check'], root);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /No issues found\./);

  const json = run(['check', '--json'], root);
  assert.equal(json.status, 0);
  const report = JSON.parse(json.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.summary.checkedCommands, 3);
  assert.equal(report.summary.errors, 0);
});

test('check fails on a broken command and reports it in JSON', (t) => {
  const root = createNodeProject(t);
  assert.equal(run(['init'], root).status, 0);
  const agentsPath = path.join(root, 'AGENTS.md');
  fs.writeFileSync(
    agentsPath,
    fs.readFileSync(agentsPath, 'utf8').replaceAll('npm run test', 'npm run nonexistent'),
  );

  const json = run(['check', '--json'], root);
  assert.equal(json.status, 1);
  const report = JSON.parse(json.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.summary.errors, 1);
  assert.ok(report.issues.some((issue) => issue.code === 'missing-script'));
});

test('check --strict fails on warnings while default check succeeds', (t) => {
  const root = createTempDir(t);
  fs.writeFileSync(
    path.join(root, 'AGENTS.md'),
    [
      '# AGENTS.md',
      '',
      '## Overview',
      '',
      'A small project.',
      '',
      '## Verification',
      '',
      '```bash',
      'node --version',
      '```',
      '',
    ].join('\n'),
  );

  const normal = run(['check'], root);
  assert.equal(normal.status, 0);
  assert.match(normal.stdout, /use --strict to fail on warnings/);

  const strict = run(['check', '--strict'], root);
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /strict mode fails on warnings/);
});

test('check reports a missing AGENTS.md and a missing directory', (t) => {
  const root = createTempDir(t);

  const missing = run(['check', '--json'], root);
  assert.equal(missing.status, 1);
  const report = JSON.parse(missing.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.issues[0].code, 'missing-agents-file');

  const noDir = run(['check', path.join(root, 'does-not-exist')], root);
  assert.equal(noDir.status, 1);
  assert.match(noDir.stderr, /Directory not found/);
});
