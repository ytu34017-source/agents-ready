import assert from 'node:assert/strict';
import test from 'node:test';

import { collectShellBlocks, lintCommands } from '../src/commands.js';
import { createProject, createTempDir, writeFiles } from '../test-support/helpers.js';

function fenced(lines) {
  return `# Test\n\n\`\`\`bash\n${lines.join('\n')}\n\`\`\`\n`;
}

function nodeProject(t, scripts = { build: 'tsc', test: 'node --test', lint: 'eslint .' }) {
  return createProject(t, {
    'package.json': JSON.stringify({ name: 'demo', scripts }),
  });
}

test('collectShellBlocks reads shell fences and ignores other languages', () => {
  const content = [
    '# Test',
    '',
    '```bash',
    '$ npm run build',
    'npm test  # inline comment',
    '```',
    '',
    '```js',
    'const value = 1;',
    '```',
    '',
    '~~~console',
    '> npm run lint',
    '~~~',
    '',
  ].join('\n');

  const blocks = collectShellBlocks(content);

  assert.equal(blocks.length, 2);
  assert.deepEqual(
    blocks[0].map((entry) => ({ line: entry.line, text: entry.text })),
    [
      { line: 4, text: 'npm run build' },
      { line: 5, text: 'npm test' },
    ],
  );
  assert.deepEqual(
    blocks[1].map((entry) => entry.text),
    ['npm run lint'],
  );
});

test('collectShellBlocks joins backslash continuations and ignores indented non-fences', () => {
  const content = [
    '    ```bash',
    '    npm run build',
    '    ```',
    '```bash',
    'npm run test \\',
    '  --watch=false',
    '```',
    '',
  ].join('\n');

  const blocks = collectShellBlocks(content);

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0][0].text, 'npm run test --watch=false');
});

test('lintCommands validates Node scripts and ignores setup-style commands', (t) => {
  const root = nodeProject(t);
  const result = lintCommands(fenced(['npm install', 'npm run build', 'npm test']), root);

  assert.equal(result.checked, 2);
  assert.deepEqual(result.issues, []);
});

test('lintCommands reports a missing npm script with its line number', (t) => {
  const root = nodeProject(t);
  const result = lintCommands(fenced(['npm run build', 'npm run deploy']), root);

  assert.equal(result.checked, 2);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].severity, 'error');
  assert.equal(result.issues[0].code, 'missing-script');
  assert.match(result.issues[0].message, /Script "deploy" is not defined/);
  assert.equal(result.issues[0].line, 5);
});

test('lintCommands reports missing and invalid package.json files', (t) => {
  const empty = createTempDir(t);
  const missing = lintCommands(fenced(['npm run build']), empty);
  assert.equal(missing.checked, 1);
  assert.equal(missing.issues[0].code, 'missing-package-json');

  const broken = createProject(t, { 'package.json': '{ not json' });
  const invalid = lintCommands(fenced(['npm run build']), broken);
  assert.equal(invalid.checked, 1);
  assert.equal(invalid.issues[0].code, 'invalid-package-json');
});

test('lintCommands warns when the package manager differs from the repository', (t) => {
  const root = createProject(t, {
    'package.json': JSON.stringify({ name: 'demo', scripts: { build: 'tsc' } }),
    'package-lock.json': '{}',
  });

  const result = lintCommands(fenced(['pnpm run build']), root);

  assert.equal(result.checked, 1);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].severity, 'warning');
  assert.equal(result.issues[0].code, 'package-manager-mismatch');
});

test('lintCommands skips commands with unsupported shell syntax', (t) => {
  const root = nodeProject(t);
  const result = lintCommands(
    fenced([
      'npm run build | tee build.log',
      'npm run $SCRIPT',
      'npm run ${SCRIPT}',
      'npm run {{script}}',
      'npm run ...',
      'npm run [script]',
    ]),
    root,
  );

  assert.equal(result.checked, 0);
  assert.deepEqual(result.issues, []);
});

test('lintCommands validates Node runtime paths and the built-in test runner', (t) => {
  const root = createProject(t, {
    'scripts/check.js': 'console.log("ok");\n',
  });

  const ok = lintCommands(fenced(['node scripts/check.js', 'node --test']), root);
  assert.equal(ok.checked, 2);
  assert.deepEqual(ok.issues, []);

  const missing = lintCommands(fenced(['node scripts/missing.js']), root);
  assert.equal(missing.checked, 1);
  assert.equal(missing.issues[0].code, 'missing-path');
  assert.match(missing.issues[0].message, /File not found: "scripts\/missing\.js"/);
});

test('lintCommands validates bash script paths', (t) => {
  const root = createProject(t, { 'scripts/setup.sh': '#!/bin/sh\n' });

  const ok = lintCommands(fenced(['bash scripts/setup.sh']), root);
  assert.equal(ok.checked, 1);
  assert.deepEqual(ok.issues, []);

  const missing = lintCommands(fenced(['sh scripts/missing.sh']), root);
  assert.equal(missing.checked, 1);
  assert.equal(missing.issues[0].code, 'missing-path');
});

test('lintCommands validates Make targets, BOM manifests, and options', (t) => {
  const root = createProject(t, {
    Makefile: `\uFEFFbuild:\n\techo build\ntest:\n\techo test\n`,
  });

  const ok = lintCommands(fenced(['make build', 'make -j 4 test', 'make TARGET=prod build']), root);
  assert.equal(ok.checked, 3);
  assert.deepEqual(ok.issues, []);

  const missing = lintCommands(fenced(['make deploy']), root);
  assert.equal(missing.checked, 1);
  assert.equal(missing.issues[0].code, 'missing-make-target');
  assert.equal(missing.issues[0].severity, 'error');
});

test('lintCommands resolves cd paths within a shell block', (t) => {
  const root = createProject(t, {
    'package.json': JSON.stringify({ name: 'root', scripts: { build: 'echo root' } }),
    'packages/app/package.json': JSON.stringify({ name: 'app', scripts: { build: 'echo app' } }),
  });

  const ok = lintCommands(
    fenced(['cd packages/app', 'npm run build', 'cd ../..', 'npm run build']),
    root,
  );
  assert.equal(ok.checked, 2);
  assert.deepEqual(ok.issues, []);

  const missing = lintCommands(fenced(['cd packages/nope']), root);
  assert.equal(missing.checked, 0);
  assert.equal(missing.issues.length, 1);
  assert.equal(missing.issues[0].code, 'missing-directory');
});

test('lintCommands validates Python tools and manifests', (t) => {
  const empty = createTempDir(t);
  const missing = lintCommands(fenced(['pytest']), empty);
  assert.equal(missing.checked, 1);
  assert.equal(missing.issues[0].code, 'missing-python-manifest');

  const root = createProject(t, { 'pyproject.toml': '[project]\nname = "demo"\n' });
  const ok = lintCommands(fenced(['python -m pytest', 'pytest', 'uv run pytest']), root);
  assert.equal(ok.checked, 3);
  assert.deepEqual(ok.issues, []);
});

test('lintCommands validates Rust and Go project manifests', (t) => {
  const root = createTempDir(t);

  const cargo = lintCommands(fenced(['cargo build']), root);
  assert.equal(cargo.checked, 1);
  assert.equal(cargo.issues[0].code, 'missing-cargo-manifest');

  const go = lintCommands(fenced(['go test ./...']), root);
  assert.equal(go.checked, 1);
  assert.equal(go.issues[0].code, 'missing-go-manifest');

  writeFiles(root, { 'Cargo.toml': '[package]\nname = "demo"\n', 'go.mod': 'module demo\n' });
  assert.deepEqual(lintCommands(fenced(['cargo build', 'go test ./...']), root).issues, []);
});

test('lintCommands ignores unknown commands and handles && and ;', (t) => {
  const root = nodeProject(t);
  const result = lintCommands(
    fenced(['echo hello', 'npm run build && npm run lint', 'npm test; echo done']),
    root,
  );

  assert.equal(result.checked, 3);
  assert.deepEqual(result.issues, []);
});
