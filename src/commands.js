import fs from 'node:fs';
import path from 'node:path';
import { detectNodePackageManager, parseMakeTargets } from './detect.js';

const SHELL_LANGUAGES = new Set(['', 'bash', 'sh', 'shell', 'zsh', 'console']);

const COMMON_SCRIPTS = new Set([
  'build',
  'check',
  'dev',
  'e2e',
  'format',
  'lint',
  'start',
  'test',
  'typecheck',
]);

const YARN_PNPM_BUILTINS = new Set([
  'add',
  'audit',
  'bin',
  'cache',
  'ci',
  'completion',
  'config',
  'constraints',
  'create',
  'dedupe',
  'deploy',
  'dlx',
  'env',
  'exec',
  'fetch',
  'help',
  'import',
  'info',
  'init',
  'install',
  'licenses',
  'link',
  'list',
  'login',
  'logout',
  'ls',
  'outdated',
  'pack',
  'patch',
  'plugin',
  'prune',
  'publish',
  'rebuild',
  'remove',
  'root',
  'run',
  'run-script',
  'self-update',
  'server',
  'set',
  'setup',
  'store',
  'tag',
  'unlink',
  'uninstall',
  'up',
  'update',
  'upgrade',
  'version',
  'why',
  'workspace',
  'workspaces',
]);

const PYTHON_MANIFESTS = ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'Pipfile'];

const CARGO_PROJECT_COMMANDS = new Set([
  'bench',
  'build',
  'check',
  'clean',
  'clippy',
  'doc',
  'fix',
  'fmt',
  'metadata',
  'package',
  'publish',
  'run',
  'test',
  'tree',
  'vendor',
]);

const GO_PROJECT_COMMANDS = new Set([
  'build',
  'fmt',
  'generate',
  'list',
  'run',
  'test',
  'vet',
  'work',
]);

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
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
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function relativePath(root, target) {
  const relative = path.relative(root, target);
  return relative === '' ? '.' : relative.split(path.sep).join('/');
}

function findUp(startDir, root, names) {
  let dir = path.resolve(startDir);
  const stop = path.resolve(root);
  if (!isWithin(stop, dir)) {
    return null;
  }
  while (true) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isFile(candidate)) {
        return candidate;
      }
    }
    if (dir === stop) {
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return null;
}

function looksLikePath(token) {
  if (!token || token.startsWith('-')) {
    return false;
  }
  if (token.includes('/') || token.includes('\\')) {
    return true;
  }
  return /\.(?:[cm]?[jt]sx?|py|sh|bash|zsh|json|toml|md|txt|ya?ml)$/i.test(token);
}

function stripPrompt(line) {
  return line.replace(/^\s*[$>]\s+/, '');
}

function stripInlineComment(line) {
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const character = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function hasContinuation(text) {
  const trimmed = text.replace(/\s+$/, '');
  let count = 0;
  for (let i = trimmed.length - 1; i >= 0 && trimmed[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count % 2 === 1;
}

function parseShellBlock(rawLines) {
  const snippets = [];
  let current = null;
  for (const entry of rawLines) {
    let working = entry.text;
    if (current === null) {
      working = stripPrompt(working);
    }
    working = stripInlineComment(working);
    const trimmed = working.trim();
    if (current === null) {
      if (!trimmed) {
        continue;
      }
      const continued = hasContinuation(trimmed);
      current = {
        line: entry.line,
        text: continued ? trimmed.replace(/\\\s*$/, '').trimEnd() : trimmed,
      };
      if (!continued) {
        snippets.push(current);
        current = null;
      }
    } else {
      const continued = hasContinuation(trimmed);
      const piece = continued ? trimmed.replace(/\\\s*$/, '').trimEnd() : trimmed;
      if (piece) {
        current.text = `${current.text} ${piece}`.trim();
      }
      if (!continued) {
        snippets.push(current);
        current = null;
      }
    }
  }
  if (current) {
    snippets.push(current);
  }
  return snippets;
}

export function collectShellBlocks(content) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let inFence = false;
  let fenceCharacter = '';
  let fenceLength = 0;
  let language = '';
  let rawBlock = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!inFence) {
      const opening = line.match(/^ {0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+.-]*)/);
      if (opening) {
        inFence = true;
        fenceCharacter = opening[1][0];
        fenceLength = opening[1].length;
        language = (opening[2] ?? '').toLowerCase();
        rawBlock = [];
      }
      continue;
    }
    const closing = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/);
    if (closing && closing[1][0] === fenceCharacter && closing[1].length >= fenceLength) {
      if (SHELL_LANGUAGES.has(language)) {
        const snippets = parseShellBlock(rawBlock);
        if (snippets.length > 0) {
          blocks.push(snippets);
        }
      }
      inFence = false;
      rawBlock = [];
      continue;
    }
    if (SHELL_LANGUAGES.has(language)) {
      rawBlock.push({ line: index + 1, text: line });
    }
  }
  if (inFence && SHELL_LANGUAGES.has(language)) {
    const snippets = parseShellBlock(rawBlock);
    if (snippets.length > 0) {
      blocks.push(snippets);
    }
  }
  return blocks;
}

function skipUnsupportedLine(text) {
  if (!text) {
    return true;
  }
  if (/[|<>`]/.test(text)) {
    return true;
  }
  if (/\$\(|\$\{|\$[A-Za-z_@?#*!-]/.test(text)) {
    return true;
  }
  if (/\{\{|\}\}/.test(text)) {
    return true;
  }
  if (/(^|\s)\.\.\.(?=\s|$)/.test(text)) {
    return true;
  }
  if (/\[[^\]]*\]/.test(text)) {
    return true;
  }
  return false;
}

function splitTopLevel(line) {
  const segments = [];
  let current = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const character = line[i];
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }
    if (character === '\\' && quote !== "'") {
      current += character;
      escaped = true;
      continue;
    }
    if (quote) {
      current += character;
      if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      current += character;
      continue;
    }
    if (character === '&' && line[i + 1] === '&') {
      segments.push(current);
      current = '';
      i += 1;
      continue;
    }
    if (character === '&' || character === '|') {
      return { error: true, segments: [] };
    }
    if (character === ';') {
      segments.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  if (quote) {
    return { error: true, segments: [] };
  }
  segments.push(current);
  return { error: false, segments };
}

function tokenizeShell(segment) {
  const tokens = [];
  let current = '';
  let hasToken = false;
  let quote = null;
  let escaped = false;
  for (let i = 0; i < segment.length; i += 1) {
    const character = segment[i];
    if (escaped) {
      current += character;
      hasToken = true;
      escaped = false;
      continue;
    }
    if (quote === "'") {
      if (character === "'") {
        quote = null;
      } else {
        current += character;
        hasToken = true;
      }
      continue;
    }
    if (quote === '"') {
      if (character === '"') {
        quote = null;
      } else if (
        character === '\\' &&
        i + 1 < segment.length &&
        ['"', '\\', '$', '`'].includes(segment[i + 1])
      ) {
        current += segment[i + 1];
        hasToken = true;
        i += 1;
      } else {
        current += character;
        hasToken = true;
      }
      continue;
    }
    if (character === '\\') {
      escaped = true;
      hasToken = true;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      hasToken = true;
      continue;
    }
    if (/\s/.test(character)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += character;
    hasToken = true;
  }
  if (quote) {
    return null;
  }
  if (escaped) {
    current += '\\';
  }
  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

function addIssue(context, severity, code, message, line) {
  context.issues.push({ severity, code, message, line });
}

function loadNearestPackage(context) {
  const manifestPath = findUp(context.cwd, context.root, ['package.json']);
  if (!manifestPath) {
    return null;
  }
  const base = { path: manifestPath, dir: path.dirname(manifestPath) };
  try {
    const pkg = JSON.parse(readText(manifestPath));
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
      return { ...base, pkg: null, parseError: true };
    }
    return { ...base, pkg, parseError: false };
  } catch {
    return { ...base, pkg: null, parseError: true };
  }
}

function validateNodeScriptCommand(tokens, snippet, context) {
  const manager = tokens[0];
  const args = tokens.slice(1);
  if (args.length === 0) {
    return;
  }
  if (
    args.some(
      (arg) =>
        arg === '--workspace' ||
        arg === '--workspaces' ||
        arg === '-w' ||
        arg === '--filter' ||
        arg === '-F' ||
        arg.startsWith('--workspace=') ||
        arg.startsWith('--filter='),
    ) ||
    args.includes('--if-present')
  ) {
    return;
  }
  const sub = args[0];
  if (sub.startsWith('-')) {
    return;
  }

  let script;
  if (sub === 'run' || sub === 'run-script') {
    if (args[1] && !args[1].startsWith('-')) {
      script = args[1];
    } else {
      return;
    }
  } else if (manager === 'npm' && ['test', 't', 'start', 'stop', 'restart'].includes(sub)) {
    script = sub === 't' ? 'test' : sub;
  } else if (
    (manager === 'pnpm' || manager === 'yarn') &&
    ['test', 'start', 'stop', 'restart'].includes(sub)
  ) {
    script = sub;
  } else if (manager === 'pnpm' || manager === 'yarn') {
    if (YARN_PNPM_BUILTINS.has(sub)) {
      return;
    }
    const manifest = loadNearestPackage(context);
    const scripts = manifest?.pkg?.scripts;
    if (scripts && typeof scripts === 'object' && Object.hasOwn(scripts, sub)) {
      script = sub;
    } else if (COMMON_SCRIPTS.has(sub) || sub.includes(':')) {
      script = sub;
    } else {
      return;
    }
  } else {
    return;
  }

  if (!script) {
    return;
  }
  context.checked += 1;
  const manifest = loadNearestPackage(context);
  if (!manifest) {
    addIssue(
      context,
      'error',
      'missing-package-json',
      `No package.json found for "${tokens.join(' ')}".`,
      snippet.line,
    );
    return;
  }
  if (manifest.parseError) {
    addIssue(
      context,
      'error',
      'invalid-package-json',
      `Cannot parse ${relativePath(context.root, manifest.path)}.`,
      snippet.line,
    );
    return;
  }
  const scripts = manifest.pkg.scripts;
  const scriptMap =
    scripts && typeof scripts === 'object' && !Array.isArray(scripts) ? scripts : {};
  if (!Object.hasOwn(scriptMap, script)) {
    addIssue(
      context,
      'error',
      'missing-script',
      `Script "${script}" is not defined in ${relativePath(context.root, manifest.path)}.`,
      snippet.line,
    );
  }
  if (
    context.rootNodeInfo &&
    path.resolve(manifest.dir) === context.root &&
    context.rootNodeInfo.packageManager !== manager
  ) {
    addIssue(
      context,
      'warning',
      'package-manager-mismatch',
      `This repository uses ${context.rootNodeInfo.packageManager}, but this command uses ${manager}.`,
      snippet.line,
    );
  }
}

function validateMakeCommand(tokens, snippet, context) {
  const args = tokens.slice(1);
  let makeDir = context.cwd;
  let makefilePath = null;
  const targets = [];
  const valueFlags = new Set([
    '-f',
    '--file',
    '--makefile',
    '-C',
    '--directory',
    '-I',
    '--include-dir',
    '-l',
    '--load-average',
    '--max-load',
    '-o',
    '--old-file',
    '--assume-old',
    '-W',
    '--what-if',
    '--new-file',
    '--assume-new',
  ]);

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-j' || arg === '--jobs') {
      if (tokens[i + 2] !== undefined && /^\d+$/.test(tokens[i + 2])) {
        i += 1;
      }
      continue;
    }
    if (valueFlags.has(arg)) {
      const value = args[i + 1];
      i += 1;
      if (!value) {
        continue;
      }
      if (arg === '-f' || arg === '--file' || arg === '--makefile') {
        makefilePath = path.resolve(context.cwd, value);
      } else if (arg === '-C' || arg === '--directory') {
        makeDir = path.resolve(context.cwd, value);
      }
      continue;
    }
    if (arg.startsWith('-C') && arg.length > 2) {
      makeDir = path.resolve(context.cwd, arg.slice(2));
      continue;
    }
    if (arg.startsWith('-f') && arg.length > 2) {
      makefilePath = path.resolve(context.cwd, arg.slice(2));
      continue;
    }
    if (arg.startsWith('--directory=')) {
      makeDir = path.resolve(context.cwd, arg.slice('--directory='.length));
      continue;
    }
    if (arg.startsWith('--file=') || arg.startsWith('--makefile=')) {
      makefilePath = path.resolve(context.cwd, arg.slice(arg.indexOf('=') + 1));
      continue;
    }
    if (arg.startsWith('-')) {
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg)) {
      continue;
    }
    targets.push(arg);
  }

  if (targets.length === 0 || !isWithin(context.root, makeDir)) {
    return;
  }
  context.checked += 1;
  if (!isDirectory(makeDir)) {
    addIssue(
      context,
      'error',
      'missing-directory',
      `Directory not found: "${relativePath(context.root, makeDir)}".`,
      snippet.line,
    );
    return;
  }

  if (!makefilePath) {
    for (const candidate of ['GNUmakefile', 'Makefile', 'makefile']) {
      const candidatePath = path.join(makeDir, candidate);
      if (isFile(candidatePath)) {
        makefilePath = candidatePath;
        break;
      }
    }
  }
  if (!makefilePath) {
    addIssue(
      context,
      'error',
      'missing-makefile',
      `No Makefile found in "${relativePath(context.root, makeDir)}".`,
      snippet.line,
    );
    return;
  }
  if (!isFile(makefilePath)) {
    addIssue(
      context,
      'error',
      'missing-makefile',
      `Makefile not found: "${relativePath(context.root, makefilePath)}".`,
      snippet.line,
    );
    return;
  }
  const available = parseMakeTargets(readText(makefilePath));
  for (const target of targets) {
    if (target.includes('%') || /[$*?]/.test(target)) {
      continue;
    }
    if (!available.has(target)) {
      addIssue(
        context,
        'error',
        'missing-make-target',
        `Target "${target}" is not defined in ${relativePath(context.root, makefilePath)}.`,
        snippet.line,
      );
    }
  }
}

function validateNodeRuntime(tokens, snippet, context) {
  const command = tokens[0];
  const args = tokens.slice(1);
  const valueFlags = new Set([
    '-r',
    '--require',
    '--loader',
    '--import',
    '--env-file',
    '--conditions',
    '--inspect-port',
    '--title',
    '--max-old-space-size',
    '--input-type',
    '--tsconfig',
    '-P',
    '--compiler-options',
  ]);
  let testRunner = false;
  let candidate = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-e' || arg === '--eval' || arg === '-p' || arg === '--print') {
      return;
    }
    if (arg === '--test' || arg.startsWith('--test=')) {
      testRunner = true;
      continue;
    }
    if (arg.startsWith('-')) {
      if (valueFlags.has(arg)) {
        i += 1;
      }
      continue;
    }
    candidate = arg;
    break;
  }

  if (!candidate) {
    if (testRunner && command === 'node') {
      context.checked += 1;
    }
    return;
  }
  if (!looksLikePath(candidate)) {
    return;
  }
  context.checked += 1;
  const resolved = path.resolve(context.cwd, candidate);
  const exists =
    command === 'tsx' || command === 'ts-node' ? isFile(resolved) : fs.existsSync(resolved);
  if (!exists) {
    addIssue(context, 'error', 'missing-path', `File not found: "${candidate}".`, snippet.line);
  }
}

function validateShellScriptCommand(tokens, snippet, context) {
  const args = tokens.slice(1);
  let candidate = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-c') {
      return;
    }
    if (arg.startsWith('-') || arg.startsWith('+')) {
      if (arg === '-o' || arg === '+o') {
        i += 1;
      }
      continue;
    }
    candidate = arg;
    break;
  }
  if (!candidate || !looksLikePath(candidate)) {
    return;
  }
  context.checked += 1;
  if (!isFile(path.resolve(context.cwd, candidate))) {
    addIssue(context, 'error', 'missing-path', `File not found: "${candidate}".`, snippet.line);
  }
}

function validatePythonTool(toolName, snippet, context) {
  if (!['pytest', 'ruff', 'mypy', 'unittest'].includes(toolName)) {
    return false;
  }
  context.checked += 1;
  const manifest = findUp(context.cwd, context.root, PYTHON_MANIFESTS);
  if (!manifest) {
    addIssue(
      context,
      'error',
      'missing-python-manifest',
      `No Python project manifest found for "${toolName}".`,
      snippet.line,
    );
  }
  return true;
}

function validatePythonCommand(tokens, snippet, context) {
  const valueFlags = new Set(['-W', '-X', '-Q']);
  let index = 1;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === '-m' || token === '--module') {
      const moduleName = tokens[index + 1];
      if (moduleName) {
        validatePythonTool(moduleName, snippet, context);
      }
      return;
    }
    if (token === '-c') {
      return;
    }
    if (token.startsWith('-')) {
      index += valueFlags.has(token) ? 2 : 1;
      continue;
    }
    break;
  }
  if (index >= tokens.length) {
    return;
  }
  const candidate = tokens[index];
  if (!looksLikePath(candidate)) {
    return;
  }
  context.checked += 1;
  if (!isFile(path.resolve(context.cwd, candidate))) {
    addIssue(context, 'error', 'missing-path', `File not found: "${candidate}".`, snippet.line);
  }
}

function validatePythonRunner(tokens, snippet, context) {
  const manager = tokens[0];
  if (tokens[1] !== 'run' || !tokens[2]) {
    return;
  }
  const names =
    manager === 'uv'
      ? ['uv.lock', 'pyproject.toml']
      : manager === 'poetry' || manager === 'pdm'
        ? ['pyproject.toml']
        : ['Pipfile'];
  context.checked += 1;
  const manifest = findUp(context.cwd, context.root, names);
  if (!manifest) {
    addIssue(
      context,
      'error',
      'missing-python-manifest',
      `No ${names[0]} found for "${manager} run".`,
      snippet.line,
    );
  }
}

function validateCargoCommand(tokens, snippet, context) {
  const subcommand = tokens[1];
  if (!subcommand || subcommand.startsWith('-') || !CARGO_PROJECT_COMMANDS.has(subcommand)) {
    return;
  }
  context.checked += 1;
  if (!findUp(context.cwd, context.root, ['Cargo.toml'])) {
    addIssue(
      context,
      'error',
      'missing-cargo-manifest',
      `No Cargo.toml found for "${tokens.join(' ')}".`,
      snippet.line,
    );
  }
}

function validateGoCommand(tokens, snippet, context) {
  const subcommand = tokens[1];
  if (!subcommand || subcommand.startsWith('-') || !GO_PROJECT_COMMANDS.has(subcommand)) {
    return;
  }
  context.checked += 1;
  if (!findUp(context.cwd, context.root, ['go.mod'])) {
    addIssue(
      context,
      'error',
      'missing-go-manifest',
      `No go.mod found for "${tokens.join(' ')}".`,
      snippet.line,
    );
  }
}

function dispatchCommand(tokens, snippet, context) {
  switch (tokens[0]) {
    case 'npm':
    case 'pnpm':
    case 'yarn':
    case 'bun':
      validateNodeScriptCommand(tokens, snippet, context);
      break;
    case 'make':
      validateMakeCommand(tokens, snippet, context);
      break;
    case 'node':
    case 'nodejs':
    case 'tsx':
    case 'ts-node':
      validateNodeRuntime(tokens, snippet, context);
      break;
    case 'bash':
    case 'sh':
    case 'zsh':
      validateShellScriptCommand(tokens, snippet, context);
      break;
    case 'python':
    case 'python3':
    case 'py':
    case 'pypy3':
      validatePythonCommand(tokens, snippet, context);
      break;
    case 'pytest':
    case 'ruff':
    case 'mypy':
      validatePythonTool(tokens[0], snippet, context);
      break;
    case 'uv':
    case 'poetry':
    case 'pdm':
    case 'pipenv':
      validatePythonRunner(tokens, snippet, context);
      break;
    case 'cargo':
      validateCargoCommand(tokens, snippet, context);
      break;
    case 'go':
      validateGoCommand(tokens, snippet, context);
      break;
    default:
      break;
  }
}

function validateSnippet(snippet, context) {
  if (skipUnsupportedLine(snippet.text)) {
    return;
  }
  const split = splitTopLevel(snippet.text);
  if (split.error) {
    return;
  }
  for (const rawSegment of split.segments) {
    const segment = rawSegment.trim();
    if (!segment) {
      continue;
    }
    const tokens = tokenizeShell(segment);
    if (!tokens || tokens.length === 0) {
      continue;
    }
    let start = 0;
    while (start < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[start])) {
      start += 1;
    }
    const commandTokens = tokens.slice(start);
    if (commandTokens.length === 0) {
      continue;
    }
    if (commandTokens[0] === 'cd') {
      if (commandTokens.length !== 2) {
        continue;
      }
      const target = commandTokens[1];
      if (!target || /[~*?$]/.test(target)) {
        continue;
      }
      const next = path.resolve(context.cwd, target);
      if (!isDirectory(next)) {
        addIssue(
          context,
          'error',
          'missing-directory',
          `Directory not found: "${target}".`,
          snippet.line,
        );
        return;
      }
      context.cwd = next;
      continue;
    }
    if (!isWithin(context.root, context.cwd)) {
      continue;
    }
    dispatchCommand(commandTokens, snippet, context);
  }
}

export function lintCommands(content, root) {
  const resolvedRoot = path.resolve(root);
  const context = {
    root: resolvedRoot,
    cwd: resolvedRoot,
    issues: [],
    checked: 0,
    rootNodeInfo: null,
  };
  const rootPackagePath = path.join(resolvedRoot, 'package.json');
  if (isFile(rootPackagePath)) {
    try {
      const packageJson = JSON.parse(readText(rootPackagePath));
      if (packageJson && typeof packageJson === 'object' && !Array.isArray(packageJson)) {
        context.rootNodeInfo = detectNodePackageManager(resolvedRoot, packageJson);
      }
    } catch {
      // The invalid package.json will be reported if a documented command needs it.
    }
  }

  for (const block of collectShellBlocks(content)) {
    context.cwd = resolvedRoot;
    for (const snippet of block) {
      validateSnippet(snippet, context);
    }
  }
  return { checked: context.checked, issues: context.issues };
}
