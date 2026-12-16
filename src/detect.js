import fs from 'node:fs';
import path from 'node:path';

const CATEGORY_META = {
  dev: { label: 'Development', verify: false },
  build: { label: 'Build', verify: true },
  test: { label: 'Test', verify: true },
  e2e: { label: 'End-to-end tests', verify: true },
  lint: { label: 'Lint', verify: true },
  typecheck: { label: 'Type check', verify: true },
  formatCheck: { label: 'Format check', verify: true },
  format: { label: 'Format', verify: false },
  check: { label: 'Repository check', verify: true },
};

const LAYOUT_LABELS = new Map([
  ['src', 'source code'],
  ['lib', 'source code'],
  ['app', 'application code'],
  ['packages', 'workspace packages'],
  ['apps', 'applications'],
  ['test', 'tests'],
  ['tests', 'tests'],
  ['spec', 'tests'],
  ['__tests__', 'tests'],
  ['docs', 'documentation'],
  ['doc', 'documentation'],
  ['examples', 'examples'],
  ['example', 'examples'],
  ['scripts', 'development scripts'],
  ['tools', 'repository tooling'],
  ['.github', 'GitHub workflows and templates'],
  ['.devcontainer', 'development container configuration'],
  ['bench', 'benchmarks'],
  ['benchmarks', 'benchmarks'],
  ['migrations', 'database migrations'],
  ['infra', 'infrastructure'],
  ['infrastructure', 'infrastructure'],
  ['deploy', 'deployment configuration'],
  ['public', 'static assets'],
  ['assets', 'static assets'],
]);

const IGNORED_LAYOUT = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'out',
  'vendor',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.parcel-cache',
  'target',
  '__pycache__',
  '.venv',
  'venv',
]);

const NODE_LOCKFILES = {
  npm: ['package-lock.json', 'npm-shrinkwrap.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
};

function exists(file) {
  try {
    fs.accessSync(file);
    return true;
  } catch {
    return false;
  }
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

function readJson(file) {
  const text = readText(file);
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function cleanInline(value, maxLength = 240) {
  return String(value).replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function escapeMarkdownInline(value) {
  return cleanInline(value).replace(/`/g, "'");
}

function parseTomlScalar(raw) {
  const value = raw.trim();
  const quoted = value.match(/^(["'])([\s\S]*?)\1/);
  if (!quoted) {
    return null;
  }
  if (quoted[1] === '"') {
    return quoted[2].replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return quoted[2];
}

function parseTomlSection(text, sectionName) {
  if (!text) {
    return {};
  }
  const result = {};
  let inSection = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('[')) {
      inSection = line === `[${sectionName}]`;
      continue;
    }
    if (!inSection || line.startsWith('#')) {
      continue;
    }
    const match = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (match) {
      const scalar = parseTomlScalar(match[2]);
      if (scalar !== null) {
        result[match[1]] = scalar;
      }
    }
  }
  return result;
}

function findLockfile(root, packageManager) {
  for (const file of NODE_LOCKFILES[packageManager] ?? []) {
    if (exists(path.join(root, file))) {
      return file;
    }
  }
  return null;
}

export function detectNodePackageManager(root, pkg) {
  const declared = typeof pkg?.packageManager === 'string' ? pkg.packageManager : '';
  const declaredName = declared.split('@')[0];
  if (Object.hasOwn(NODE_LOCKFILES, declaredName)) {
    return { packageManager: declaredName, lockfile: findLockfile(root, declaredName) };
  }
  for (const packageManager of ['pnpm', 'yarn', 'bun', 'npm']) {
    const lockfile = findLockfile(root, packageManager);
    if (lockfile) {
      return { packageManager, lockfile };
    }
  }
  return { packageManager: 'npm', lockfile: null };
}

function nodeRunCommand(packageManager, script) {
  switch (packageManager) {
    case 'pnpm':
      return `pnpm run ${script}`;
    case 'yarn':
      return `yarn run ${script}`;
    case 'bun':
      return `bun run ${script}`;
    default:
      return `npm run ${script}`;
  }
}

function nodeInstallCommand(packageManager, lockfile) {
  switch (packageManager) {
    case 'pnpm':
      return lockfile ? 'pnpm install --frozen-lockfile' : 'pnpm install';
    case 'yarn':
      return lockfile ? 'yarn install --frozen-lockfile' : 'yarn install';
    case 'bun':
      return lockfile ? 'bun install --frozen-lockfile' : 'bun install';
    default:
      return lockfile ? 'npm ci' : 'npm install';
  }
}

function pickScript(scripts, candidates) {
  for (const name of candidates) {
    if (Object.hasOwn(scripts, name)) {
      return name;
    }
  }
  return null;
}

function makeNodeCommand(packageManager, script, category) {
  const meta = CATEGORY_META[category];
  return {
    key: category,
    label: meta.label,
    command: nodeRunCommand(packageManager, script),
    verify: meta.verify,
    script,
  };
}

function detectNode(root) {
  const manifestPath = path.join(root, 'package.json');
  const pkg = readJson(manifestPath);
  if (!pkg) {
    return null;
  }
  const { packageManager, lockfile } = detectNodePackageManager(root, pkg);
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const commands = [];
  const used = new Set();

  const push = (script, category) => {
    if (script && !used.has(script)) {
      used.add(script);
      commands.push(makeNodeCommand(packageManager, script, category));
    }
  };

  push(pickScript(scripts, ['dev', 'start:dev', 'develop', 'serve', 'start']), 'dev');
  push(pickScript(scripts, ['build', 'compile', 'bundle']), 'build');
  push(pickScript(scripts, ['test', 'test:unit', 'unit']), 'test');
  push(pickScript(scripts, ['test:e2e', 'e2e', 'test:integration', 'integration']), 'e2e');
  push(pickScript(scripts, ['lint']), 'lint');
  push(pickScript(scripts, ['typecheck', 'type-check', 'check-types', 'tsc']), 'typecheck');
  const formatCheck = pickScript(scripts, ['format:check', 'fmt:check', 'prettier:check']);
  if (formatCheck) {
    push(formatCheck, 'formatCheck');
  } else {
    push(pickScript(scripts, ['format', 'fmt']), 'format');
  }
  push(pickScript(scripts, ['check', 'verify', 'validate']), 'check');

  return {
    id: 'node',
    label: `Node.js (${packageManager})`,
    manifest: 'package.json',
    lockfile,
    packageManager,
    name: typeof pkg.name === 'string' ? pkg.name : null,
    description: typeof pkg.description === 'string' ? pkg.description : null,
    setup: [nodeInstallCommand(packageManager, lockfile)],
    commands,
  };
}

function pythonRunnerPrefix(packageManager) {
  switch (packageManager) {
    case 'uv':
      return 'uv run ';
    case 'poetry':
      return 'poetry run ';
    case 'pdm':
      return 'pdm run ';
    case 'pipenv':
      return 'pipenv run ';
    default:
      return '';
  }
}

function pythonToolCommand(packageManager, tool) {
  const prefix = pythonRunnerPrefix(packageManager);
  if (packageManager === 'pip') {
    return `python -m ${tool}`;
  }
  return `${prefix}${tool}`;
}

function detectPython(root) {
  const files = {
    pyproject: readText(path.join(root, 'pyproject.toml')),
    requirements: readText(path.join(root, 'requirements.txt')),
    setupPy: exists(path.join(root, 'setup.py')),
    setupCfg: exists(path.join(root, 'setup.cfg')),
    pipfile: readText(path.join(root, 'Pipfile')),
    uvLock: exists(path.join(root, 'uv.lock')),
    poetryLock: exists(path.join(root, 'poetry.lock')),
    pdmLock: exists(path.join(root, 'pdm.lock')),
    pipfileLock: exists(path.join(root, 'Pipfile.lock')),
  };

  if (
    !files.pyproject &&
    files.requirements === null &&
    !files.setupPy &&
    !files.setupCfg &&
    !files.pipfile
  ) {
    return null;
  }

  let packageManager = 'pip';
  let lockfile = null;
  if (files.uvLock) {
    packageManager = 'uv';
    lockfile = 'uv.lock';
  } else if (files.poetryLock) {
    packageManager = 'poetry';
    lockfile = 'poetry.lock';
  } else if (files.pdmLock) {
    packageManager = 'pdm';
    lockfile = 'pdm.lock';
  } else if (files.pyproject && /^\[tool\.poetry\]/m.test(files.pyproject)) {
    packageManager = 'poetry';
  } else if (files.pyproject && /^\[tool\.pdm\]/m.test(files.pyproject)) {
    packageManager = 'pdm';
  } else if (files.pipfile || files.pipfileLock) {
    packageManager = 'pipenv';
    lockfile = files.pipfileLock ? 'Pipfile.lock' : null;
  }

  const pyproject = files.pyproject ?? '';
  const projectSection = parseTomlSection(
    pyproject,
    /^\[tool\.poetry\]/m.test(pyproject) && !/^\[project\]/m.test(pyproject)
      ? 'tool.poetry'
      : 'project',
  );
  const poetrySection = parseTomlSection(pyproject, 'tool.poetry');
  const name =
    projectSection.name ??
    poetrySection.name ??
    (files.setupCfg ? parseSetupCfgName(files.setupCfg) : null);
  const description = projectSection.description ?? poetrySection.description ?? null;

  let setup;
  switch (packageManager) {
    case 'uv':
      setup = 'uv sync';
      break;
    case 'poetry':
      setup = 'poetry install';
      break;
    case 'pdm':
      setup = 'pdm install';
      break;
    case 'pipenv':
      setup = lockfile ? 'pipenv install --deploy' : 'pipenv install';
      break;
    default:
      if (files.requirements !== null) {
        setup = 'python -m pip install -r requirements.txt';
      } else {
        setup = 'python -m pip install -e .';
      }
  }

  const dependencyText = [files.pyproject, files.requirements, files.pipfile, files.setupCfg]
    .filter(Boolean)
    .join('\n');
  const commands = [];
  if (/\bpytest\b/.test(dependencyText)) {
    commands.push({
      key: 'test',
      label: 'Test',
      command: pythonToolCommand(packageManager, 'pytest'),
      verify: true,
    });
  }
  if (/\bruff\b/.test(dependencyText)) {
    commands.push({
      key: 'lint',
      label: 'Lint',
      command: `${pythonToolCommand(packageManager, 'ruff')} check .`,
      verify: true,
    });
  }
  if (/\bmypy\b/.test(dependencyText)) {
    commands.push({
      key: 'typecheck',
      label: 'Type check',
      command: `${pythonToolCommand(packageManager, 'mypy')} .`,
      verify: true,
    });
  }

  return {
    id: 'python',
    label: `Python (${packageManager})`,
    manifest: 'pyproject.toml',
    lockfile,
    packageManager,
    name,
    description,
    setup: [setup],
    commands,
  };
}

function parseSetupCfgName(text) {
  let inMetadata = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('[')) {
      inMetadata = line === '[metadata]';
      continue;
    }
    if (!inMetadata) {
      continue;
    }
    const match = line.match(/^name\s*=\s*(.+)$/);
    if (match) {
      return match[1].trim();
    }
  }
  return null;
}

function detectRust(root) {
  const manifest = readText(path.join(root, 'Cargo.toml'));
  if (manifest === null) {
    return null;
  }
  const section = parseTomlSection(manifest, 'package');
  return {
    id: 'rust',
    label: 'Rust (Cargo)',
    manifest: 'Cargo.toml',
    lockfile: exists(path.join(root, 'Cargo.lock')) ? 'Cargo.lock' : null,
    packageManager: 'cargo',
    name: section.name ?? null,
    description: section.description ?? null,
    setup: [],
    commands: [
      { key: 'build', label: 'Build', command: 'cargo build', verify: true },
      { key: 'test', label: 'Test', command: 'cargo test', verify: true },
      {
        key: 'lint',
        label: 'Lint',
        command: 'cargo clippy --all-targets --all-features',
        verify: true,
      },
      {
        key: 'formatCheck',
        label: 'Format check',
        command: 'cargo fmt --all -- --check',
        verify: true,
      },
    ],
  };
}

function detectGo(root) {
  const manifest = readText(path.join(root, 'go.mod'));
  if (manifest === null) {
    return null;
  }
  const moduleMatch = manifest.match(/^module\s+(\S+)/m);
  const moduleName = moduleMatch ? moduleMatch[1] : null;
  return {
    id: 'go',
    label: 'Go',
    manifest: 'go.mod',
    lockfile: exists(path.join(root, 'go.sum')) ? 'go.sum' : null,
    packageManager: 'go',
    name: moduleName ? moduleName.split('/').filter(Boolean).pop() : null,
    description: null,
    setup: [],
    commands: [
      { key: 'build', label: 'Build', command: 'go build ./...', verify: true },
      { key: 'test', label: 'Test', command: 'go test ./...', verify: true },
    ],
  };
}

export function parseMakeTargets(text) {
  const targets = new Set();
  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (/^\s/.test(rawLine) || rawLine.trim().startsWith('#')) {
      continue;
    }
    const match = rawLine.match(/^([A-Za-z0-9_.%/-]+(?:\s+[A-Za-z0-9_.%/-]+)*)\s*:(?!=)/);
    if (!match) {
      continue;
    }
    for (const target of match[1].split(/\s+/)) {
      if (!target.startsWith('.') && !target.includes('%')) {
        targets.add(target);
      }
    }
  }
  return targets;
}

function detectMake(root) {
  let makefile = null;
  for (const candidate of ['GNUmakefile', 'Makefile', 'makefile']) {
    if (exists(path.join(root, candidate))) {
      makefile = candidate;
      break;
    }
  }
  if (!makefile) {
    return null;
  }
  const text = readText(path.join(root, makefile)) ?? '';
  const targets = parseMakeTargets(text);
  const makeMeta = [
    ['dev', ['dev', 'serve', 'run'], 'Development', false],
    ['build', ['build'], 'Build', true],
    ['test', ['test'], 'Test', true],
    ['lint', ['lint'], 'Lint', true],
    ['typecheck', ['typecheck', 'type-check'], 'Type check', true],
    ['formatCheck', ['format-check', 'fmt-check', 'check-format'], 'Format check', true],
    ['format', ['format', 'fmt'], 'Format', false],
    ['check', ['check', 'verify'], 'Repository check', true],
  ];
  const commands = [];
  for (const [key, candidates, label, verify] of makeMeta) {
    const target = candidates.find((candidate) => targets.has(candidate));
    if (target) {
      commands.push({ key, label, command: `make ${target}`, verify, target });
    }
  }
  if (commands.length === 0) {
    return null;
  }
  return {
    id: 'make',
    label: 'Make',
    manifest: makefile,
    lockfile: null,
    packageManager: 'make',
    name: null,
    description: null,
    setup: [],
    commands,
  };
}

export function detectLayout(root) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const dirs = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => {
      if (IGNORED_LAYOUT.has(name)) {
        return false;
      }
      return !name.startsWith('.') || name === '.github' || name === '.devcontainer';
    })
    .sort((a, b) => a.localeCompare(b));
  const ordered = [
    ...dirs.filter((name) => LAYOUT_LABELS.has(name)),
    ...dirs.filter((name) => !LAYOUT_LABELS.has(name)),
  ];
  return ordered.slice(0, 12).map((name) => ({
    path: `${name}/`,
    label: LAYOUT_LABELS.get(name) ?? null,
  }));
}

export function detectRepository(root) {
  const resolvedRoot = path.resolve(root);
  if (!isDirectory(resolvedRoot)) {
    throw new Error(`Not a directory: ${resolvedRoot}`);
  }
  const groups = [
    detectNode(resolvedRoot),
    detectPython(resolvedRoot),
    detectRust(resolvedRoot),
    detectGo(resolvedRoot),
    detectMake(resolvedRoot),
  ].filter(Boolean);

  const projectName = groups.find((group) => group.name)?.name ?? path.basename(resolvedRoot);
  const description = groups.find((group) => group.description)?.description ?? null;
  return {
    root: resolvedRoot,
    name: escapeMarkdownInline(projectName),
    description: description ? escapeMarkdownInline(description) : null,
    groups,
    layout: detectLayout(resolvedRoot),
    stack: groups.map((group) => group.label),
    hasContributing: exists(path.join(resolvedRoot, 'CONTRIBUTING.md')),
  };
}
