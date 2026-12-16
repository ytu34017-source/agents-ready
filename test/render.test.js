import assert from 'node:assert/strict';
import test from 'node:test';

import { detectRepository } from '../src/detect.js';
import {
  END_MARKER,
  START_MARKER,
  extractManagedBlock,
  renderAgentsFile,
  renderManagedBlock,
  replaceManagedBlock,
} from '../src/render.js';
import { createProject } from '../test-support/helpers.js';

function createNodeRepo(t) {
  const root = createProject(t, {
    'package.json': JSON.stringify({
      name: 'render-demo',
      description: 'Shows rendered output.',
      scripts: { build: 'tsc', test: 'node --test', lint: 'eslint .' },
    }),
    'package-lock.json': '{}',
  });
  return root;
}

test('renderAgentsFile creates a complete, verifiable document', (t) => {
  const repo = detectRepository(createNodeRepo(t));
  const content = renderAgentsFile(repo);

  assert.ok(content.startsWith('# AGENTS.md\n'));
  assert.equal(content.split(START_MARKER).length, 2);
  assert.equal(content.split(END_MARKER).length, 2);
  assert.match(content, /## Project snapshot/);
  assert.match(content, /## Setup\n\n```bash\nnpm ci\n```/);
  assert.match(content, /\| Build \| `npm run build` \|/);
  assert.match(content, /\| Test \| `npm run test` \|/);
  assert.match(content, /\| Lint \| `npm run lint` \|/);
  assert.match(
    content,
    /## Verification\n\nBefore finishing, run:\n\n```bash\nnpm run build\nnpm run test\nnpm run lint\n```/,
  );
  assert.match(content, /## Project-specific notes/);
});

test('renderManagedBlock handles a repository with no detected manifests', () => {
  const repo = {
    name: 'empty',
    description: null,
    groups: [],
    layout: [],
    stack: [],
    hasContributing: false,
  };

  const block = renderManagedBlock(repo);

  assert.match(block, /\*\*Stack:\*\* not detected/);
  assert.match(block, /No dependency setup step was detected/);
  assert.match(block, /No development commands were detected/);
  assert.match(block, /No verification commands were detected/);
  assert.doesNotMatch(block, /Before finishing, run:/);
});

test('renderManagedBlock includes layout, contributing, and deduplicated verification', () => {
  const repo = {
    name: 'multi',
    description: 'Multi-stack project.',
    groups: [
      {
        id: 'node',
        label: 'Node.js (npm)',
        setup: ['npm ci'],
        commands: [
          { key: 'test', label: 'Test', command: 'npm run test', verify: true },
          { key: 'build', label: 'Build', command: 'npm run build', verify: true },
        ],
      },
      {
        id: 'make',
        label: 'Make',
        setup: [],
        commands: [
          { key: 'test', label: 'Test', command: 'npm run test', verify: true },
          { key: 'lint', label: 'Lint', command: 'make lint', verify: true },
        ],
      },
    ],
    layout: [{ path: 'src/', label: 'Source code' }],
    stack: ['Node.js (npm)', 'Make'],
    hasContributing: true,
  };

  const block = renderManagedBlock(repo);

  assert.match(block, /Read `CONTRIBUTING\.md` before making a large change\./);
  assert.match(block, /- `src\/` — Source code/);
  const verification = block.split('## Verification')[1];
  assert.equal((verification.match(/npm run test/g) ?? []).length, 1);
  assert.match(block, /```bash\nnpm run test\nnpm run build\nmake lint\n```/);
});

test('renderManagedBlock labels setup commands when multiple stacks need setup', () => {
  const repo = {
    name: 'multi-setup',
    description: null,
    groups: [
      { id: 'a', label: 'A', setup: ['a install'], commands: [] },
      { id: 'b', label: 'B', setup: ['b install'], commands: [] },
    ],
    layout: [],
    stack: ['A', 'B'],
    hasContributing: false,
  };

  const block = renderManagedBlock(repo);

  assert.match(block, /```bash\n# A\na install\n# B\nb install\n```/);
});

test('extractManagedBlock distinguishes missing, valid, and malformed markers', () => {
  assert.deepEqual(extractManagedBlock('# No markers\n'), {
    found: false,
    valid: true,
    block: null,
  });

  const valid = extractManagedBlock(`${START_MARKER}\nhello\n${END_MARKER}\n`);
  assert.deepEqual(valid, { found: true, valid: true, block: 'hello' });

  const missingEnd = extractManagedBlock(`${START_MARKER}\nhello\n`);
  assert.deepEqual(missingEnd, { found: true, valid: false, block: null });

  const duplicate = extractManagedBlock(
    `${START_MARKER}\na\n${END_MARKER}\n${START_MARKER}\nb\n${END_MARKER}`,
  );
  assert.deepEqual(duplicate, { found: true, valid: false, block: null });

  const reversed = extractManagedBlock(`${END_MARKER}\na\n${START_MARKER}`);
  assert.deepEqual(reversed, { found: true, valid: false, block: null });
});

test('replaceManagedBlock preserves content outside the markers', () => {
  const original = [
    '# AGENTS.md',
    '',
    START_MARKER,
    'old block',
    END_MARKER,
    '',
    '## Notes',
    '',
    'Keep this.',
    '',
  ].join('\n');

  const result = replaceManagedBlock(original, 'new block');

  assert.equal(
    result,
    [
      '# AGENTS.md',
      '',
      START_MARKER,
      'new block',
      END_MARKER,
      '',
      '## Notes',
      '',
      'Keep this.',
      '',
    ].join('\n'),
  );
});

test('replaceManagedBlock preserves CRLF line endings', () => {
  const original = `# AGENTS.md\r\n\r\n${START_MARKER}\r\nold\r\n${END_MARKER}\r\n\r\n## Notes\r\n\r\nKeep this.\r\n`;
  const result = replaceManagedBlock(original, 'line one\nline two');

  assert.ok(result.includes('\r\n'));
  assert.ok(!result.replace(/\r\n/g, '').includes('\n'));
  assert.ok(result.includes(`${START_MARKER}\r\nline one\r\nline two\r\n${END_MARKER}`));
  assert.ok(result.endsWith('## Notes\r\n\r\nKeep this.\r\n'));
});

test('replaceManagedBlock rejects missing, duplicate, and reversed markers', () => {
  assert.throws(() => replaceManagedBlock('# No markers\n', 'block'), /Expected exactly one/);
  assert.throws(
    () => replaceManagedBlock(`${START_MARKER}\na\n${END_MARKER}\n${START_MARKER}`, 'block'),
    /Expected exactly one/,
  );
  assert.throws(
    () => replaceManagedBlock(`${END_MARKER}\na\n${START_MARKER}`, 'block'),
    /end marker appears before the start marker/,
  );
});
