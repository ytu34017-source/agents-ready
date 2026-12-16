import assert from 'node:assert/strict';
import test from 'node:test';

import { checkAgentsContent, checkRepository } from '../src/check.js';
import { detectRepository } from '../src/detect.js';
import { END_MARKER, START_MARKER, renderAgentsFile } from '../src/render.js';
import { createProject, createTempDir } from '../test-support/helpers.js';

function createNodeRepo(t) {
  return createProject(t, {
    'package.json': JSON.stringify({
      name: 'check-demo',
      description: 'Checks AGENTS.md.',
      scripts: { build: 'tsc', test: 'node --test' },
    }),
  });
}

function generatedFor(root) {
  return renderAgentsFile(detectRepository(root));
}

test('checkRepository passes a freshly generated AGENTS.md', (t) => {
  const root = createNodeRepo(t);
  const content = generatedFor(root);

  const result = checkAgentsContent(content, detectRepository(root), { strict: true });

  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.summary.errors, 0);
  assert.equal(result.summary.warnings, 0);
  assert.equal(result.summary.sectionsFound, 4);
  assert.equal(result.summary.sectionsExpected, 4);
  assert.equal(result.summary.checkedCommands, 2);
  assert.equal(result.summary.managedBlock, true);
});

test('freshly generated documents pass strict checks for every ecosystem', (t) => {
  const projects = [
    [
      'Node.js',
      {
        'package.json': JSON.stringify({
          name: 'node-demo',
          scripts: { build: 'tsc', test: 'node --test', lint: 'eslint .' },
        }),
      },
    ],
    [
      'Python',
      {
        'pyproject.toml': [
          '[project]',
          'name = "python-demo"',
          'dependencies = ["pytest", "ruff", "mypy"]',
          '',
        ].join('\n'),
        'uv.lock': '',
      },
    ],
    [
      'Rust',
      {
        'Cargo.toml': ['[package]', 'name = "rust-demo"', 'version = "0.1.0"', ''].join('\n'),
      },
    ],
    [
      'Go',
      {
        'go.mod': ['module example.com/go-demo', '', 'go 1.22', ''].join('\n'),
      },
    ],
    [
      'Make',
      {
        Makefile: [
          'build:',
          '\techo build',
          'test:',
          '\techo test',
          'lint:',
          '\techo lint',
          '',
        ].join('\n'),
      },
    ],
  ];

  for (const [name, files] of projects) {
    const root = createProject(t, files);
    const repo = detectRepository(root);
    const result = checkAgentsContent(renderAgentsFile(repo), repo, { strict: true });
    assert.equal(result.ok, true, `${name}: ${JSON.stringify(result.issues)}`);
  }
});

test('checkRepository reports a missing AGENTS.md', (t) => {
  const root = createNodeRepo(t);

  const result = checkRepository(root);

  assert.equal(result.ok, false);
  assert.equal(result.issues[0].code, 'missing-agents-file');
  assert.equal(result.summary.errors, 1);
});

test('checkAgentsContent accepts a hand-written document without managed markers', (t) => {
  const root = createNodeRepo(t);
  const content = [
    '# Project',
    '',
    '## About',
    'A small project.',
    '',
    '## Setup',
    'Install dependencies.',
    '',
    '## Commands',
    'Run the checks.',
    '',
    '```bash',
    'npm run build',
    'npm test',
    '```',
    '',
    '## Verification',
    'Run the commands above.',
    '',
  ].join('\n');

  const result = checkAgentsContent(content, detectRepository(root));

  assert.equal(result.ok, true);
  assert.equal(result.summary.managedBlock, false);
  assert.equal(result.summary.checkedCommands, 2);
  assert.deepEqual(result.issues, []);
});

test('checkAgentsContent warns about missing recommended sections and failing strict mode', (t) => {
  const root = createNodeRepo(t);

  const result = checkAgentsContent('# AGENTS.md\n\nNothing yet.\n', detectRepository(root));

  assert.equal(result.ok, true);
  assert.equal(result.summary.sectionsFound, 0);
  assert.equal(result.summary.errors, 0);
  assert.ok(result.summary.warnings >= 5);
  assert.equal(result.issues.filter((issue) => issue.code === 'missing-section').length, 4);
  assert.ok(result.issues.some((issue) => issue.code === 'no-verifiable-commands'));

  const strict = checkAgentsContent('# AGENTS.md\n\nNothing yet.\n', detectRepository(root), {
    strict: true,
  });
  assert.equal(strict.ok, false);
  assert.equal(strict.strict, true);
});

test('checkAgentsContent reports invalid commands and broken links as errors', (t) => {
  const root = createNodeRepo(t);
  const content = [
    '# Project',
    '',
    '## Overview',
    'See [the missing page](missing.md) and [the docs](https://example.com) and [a section](#setup).',
    '',
    '## Setup',
    'Install dependencies.',
    '',
    '## Commands',
    '```bash',
    'npm run missing',
    '```',
    '',
    '## Verification',
    'Run the checks.',
    '',
  ].join('\n');

  const result = checkAgentsContent(content, detectRepository(root));

  assert.equal(result.ok, false);
  assert.equal(result.summary.errors, 2);
  assert.equal(result.summary.checkedLinks, 1);
  assert.deepEqual(
    result.issues.map((issue) => issue.code),
    ['broken-link', 'missing-script'],
  );
});

test('checkAgentsContent rejects local links that escape the repository', (t) => {
  const root = createNodeRepo(t);
  const content = [
    '# Project',
    '',
    '## Overview',
    'See [the parent directory](../).',
    '',
    '## Setup',
    'Install dependencies.',
    '',
    '## Commands',
    '```bash',
    'npm run build',
    '```',
    '',
    '## Verification',
    'Run the checks.',
    '',
  ].join('\n');

  const result = checkAgentsContent(content, detectRepository(root), { freshness: false });

  assert.equal(result.ok, false);
  assert.equal(result.summary.errors, 1);
  assert.equal(result.summary.checkedLinks, 1);
  assert.deepEqual(
    result.issues.map((issue) => issue.code),
    ['broken-link'],
  );
});

test('checkAgentsContent warns about a stale managed block and honors freshness: false', (t) => {
  const root = createNodeRepo(t);
  const original = generatedFor(root);
  const stale = original.replace('`check-demo`', '`previous-name`');
  assert.notEqual(stale, original);

  const result = checkAgentsContent(stale, detectRepository(root));

  assert.equal(result.ok, true);
  assert.equal(result.summary.warnings, 1);
  assert.equal(result.issues[0].code, 'stale-managed-block');
  assert.equal(result.issues[0].severity, 'warning');

  const strict = checkAgentsContent(stale, detectRepository(root), { strict: true });
  assert.equal(strict.ok, false);

  const skipped = checkAgentsContent(stale, detectRepository(root), { freshness: false });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.summary.warnings, 0);
  assert.equal(skipped.summary.managedBlock, false);
});

test('checkAgentsContent warns about malformed managed markers', (t) => {
  const root = createNodeRepo(t);
  const content = generatedFor(root).replace(END_MARKER, '');
  const result = checkAgentsContent(content, detectRepository(root));

  assert.equal(result.ok, true);
  assert.ok(result.issues.some((issue) => issue.code === 'invalid-managed-block'));
});

test('checkAgentsContent reports an empty verification section', (t) => {
  const root = createNodeRepo(t);
  const content = [
    '# Project',
    '',
    '## Overview',
    'A project.',
    '',
    '## Setup',
    'Install dependencies.',
    '',
    '## Commands',
    'No commands are documented.',
    '',
    '## Verification',
    'Run the checks.',
    '',
  ].join('\n');

  const result = checkAgentsContent(content, detectRepository(root));

  assert.equal(result.summary.checkedCommands, 0);
  assert.ok(result.issues.some((issue) => issue.code === 'no-verifiable-commands'));
  assert.ok(result.issues.some((issue) => issue.code === 'missing-section') === false);
});

test('checkAgentsContent keeps start and end markers out of required-section matching', (t) => {
  const root = createTempDir(t);
  const content = [START_MARKER, 'No headings here.', END_MARKER, ''].join('\n');

  const result = checkAgentsContent(content, detectRepository(root), { freshness: false });

  assert.equal(result.summary.sectionsFound, 0);
  assert.equal(result.issues.filter((issue) => issue.code === 'missing-section').length, 4);
});
