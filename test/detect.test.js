import assert from 'node:assert/strict';
import test from 'node:test';

import {
  detectLayout,
  detectNodePackageManager,
  detectRepository,
  parseMakeTargets,
} from '../src/detect.js';
import { createProject, createTempDir, writeFiles } from '../test-support/helpers.js';

test('detectNodePackageManager prefers the declared packageManager', (t) => {
  const root = createTempDir(t);
  writeFiles(root, { 'package-lock.json': '{}', 'pnpm-lock.yaml': '', 'yarn.lock': '' });

  const result = detectNodePackageManager(root, { packageManager: 'pnpm@9.0.0' });

  assert.deepEqual(result, { packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml' });
});

test('detectNodePackageManager uses lockfiles when packageManager is absent', (t) => {
  const root = createTempDir(t);
  writeFiles(root, { 'yarn.lock': '' });

  assert.deepEqual(detectNodePackageManager(root, {}), {
    packageManager: 'yarn',
    lockfile: 'yarn.lock',
  });
});

test('detectRepository discovers a Node.js project and its scripts', (t) => {
  const root = createProject(t, {
    'package.json': JSON.stringify({
      name: 'acme-tool',
      description: 'A useful tool.',
      scripts: {
        dev: 'vite',
        build: 'tsc',
        test: 'node --test',
        'test:e2e': 'playwright test',
        lint: 'eslint .',
        typecheck: 'tsc --noEmit',
        'format:check': 'prettier --check .',
        check: 'npm run lint',
      },
    }),
    'package-lock.json': '{}',
    'CONTRIBUTING.md': '# Contributing\n',
    'src/index.js': '',
    'node_modules/pkg/index.js': '',
    '.github/workflows/ci.yml': '',
  });

  const repo = detectRepository(root);

  assert.equal(repo.name, 'acme-tool');
  assert.equal(repo.description, 'A useful tool.');
  assert.equal(repo.stack[0], 'Node.js (npm)');
  const node = repo.groups.find((group) => group.id === 'node');
  assert.equal(node.setup[0], 'npm ci');
  assert.deepEqual(
    node.commands.map((entry) => entry.command),
    [
      'npm run dev',
      'npm run build',
      'npm run test',
      'npm run test:e2e',
      'npm run lint',
      'npm run typecheck',
      'npm run format:check',
      'npm run check',
    ],
  );
  assert.equal(node.commands.find((entry) => entry.key === 'dev').verify, false);
  assert.equal(node.commands.find((entry) => entry.key === 'test').verify, true);
  assert.equal(repo.hasContributing, true);
  assert.deepEqual(
    repo.layout.map((item) => item.path),
    ['.github/', 'src/'],
  );
});

test('detectRepository reads package.json with a UTF-8 BOM', (t) => {
  const root = createProject(t, {
    'package.json': `\uFEFF${JSON.stringify({ name: 'bom-app', scripts: { build: 'echo build' } })}`,
  });

  const repo = detectRepository(root);

  assert.equal(repo.name, 'bom-app');
  assert.ok(repo.groups.some((group) => group.id === 'node'));
});

test('detectRepository falls back to a skeleton when no manifest is supported', (t) => {
  const root = createTempDir(t);

  const repo = detectRepository(root);

  assert.deepEqual(repo.groups, []);
  assert.equal(repo.description, null);
  assert.equal(typeof repo.name, 'string');
});

test('detectRepository supports Python with uv', (t) => {
  const root = createProject(t, {
    'pyproject.toml': [
      '[project]',
      'name = "demo-py"',
      'description = "Python demo"',
      'dependencies = ["pytest", "ruff"]',
      '',
    ].join('\n'),
    'uv.lock': '',
  });

  const repo = detectRepository(root);
  const python = repo.groups.find((group) => group.id === 'python');

  assert.ok(python);
  assert.equal(python.label, 'Python (uv)');
  assert.equal(repo.name, 'demo-py');
  assert.equal(python.setup[0], 'uv sync');
  assert.deepEqual(
    python.commands.map((entry) => entry.command),
    ['uv run pytest', 'uv run ruff check .'],
  );
});

test('detectRepository supports Rust and Go manifests', (t) => {
  const rustRoot = createProject(t, {
    'Cargo.toml': '[package]\nname = "demo-rs"\ndescription = "Rust demo"\n',
  });
  const goRoot = createProject(t, { 'go.mod': 'module example.com/acme/demo-go\n\ngo 1.22\n' });

  const rust = detectRepository(rustRoot);
  const go = detectRepository(goRoot);

  assert.equal(rust.groups.find((group) => group.id === 'rust').label, 'Rust (Cargo)');
  assert.deepEqual(
    rust.groups.find((group) => group.id === 'rust').commands.map((entry) => entry.command),
    [
      'cargo build',
      'cargo test',
      'cargo clippy --all-targets --all-features',
      'cargo fmt --all -- --check',
    ],
  );
  assert.equal(go.groups.find((group) => group.id === 'go').label, 'Go');
  assert.equal(go.name, 'demo-go');
  assert.deepEqual(
    go.groups.find((group) => group.id === 'go').commands.map((entry) => entry.command),
    ['go build ./...', 'go test ./...'],
  );
});

test('detectRepository discovers Make targets without duplicating other stacks', (t) => {
  const root = createProject(t, {
    Makefile: [
      '.PHONY: build test deploy',
      'build: ## build it',
      '\techo build',
      'test: build',
      '\techo test',
      'deploy:',
      '\techo deploy',
      '',
    ].join('\n'),
  });

  const repo = detectRepository(root);
  const make = repo.groups.find((group) => group.id === 'make');

  assert.ok(make);
  assert.deepEqual(
    make.commands.map((entry) => entry.command),
    ['make build', 'make test'],
  );
  assert.equal(make.commands.find((entry) => entry.key === 'build').verify, true);
});

test('parseMakeTargets handles multiple targets, patterns, and a BOM', () => {
  const targets = parseMakeTargets('\uFEFFbuild test: deps\n%.o: %.c\n.Phony: all\ndeploy :\n');

  assert.ok(targets.has('build'));
  assert.ok(targets.has('test'));
  assert.ok(targets.has('deploy'));
  assert.ok(!targets.has('.Phony'));
  assert.ok(!targets.has('%.o'));
});

test('detectLayout ignores dependency and VCS directories', (t) => {
  const root = createProject(t, {
    'node_modules/a/index.js': '',
    '.git/config': '',
    'src/index.js': '',
    'tests/unit.test.js': '',
    'docs/index.md': '',
  });

  const layout = detectLayout(root);

  assert.deepEqual(
    layout.map((item) => item.path),
    ['docs/', 'src/', 'tests/'],
  );
});
