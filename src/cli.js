#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRepository } from './check.js';
import { detectRepository } from './detect.js';
import { renderAgentsFile, renderManagedBlock, replaceManagedBlock } from './render.js';

const packageJson = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const VERSION = packageJson.version;

const HELP = `agents-ready v${VERSION}

Generate and verify AGENTS.md so AI coding agents get accurate setup and command instructions.

Usage:
  agents-ready init [directory] [--force] [--dry-run]
  agents-ready sync [directory] [--dry-run]
  agents-ready check [directory] [--json] [--strict] [--no-freshness]

Commands:
  init    Create AGENTS.md from the repository's detected manifests
  sync    Refresh only the generated block in an existing AGENTS.md
  check   Verify sections, commands, local links, and generated-block freshness

Options:
  --force          init: replace an existing AGENTS.md
  --dry-run        init, sync: print the result without writing files
  --json           check: print machine-readable JSON
  --strict         check: treat warnings as errors
  --no-freshness   check: skip the managed-block freshness check
  -h, --help       Show help
  -v, --version    Show the version

Exit codes:
  0  Success
  1  Failure (check errors, or strict-mode warnings)
  2  Usage error
`;

function commandHelp(command) {
  const intro = {
    init: "Create an AGENTS.md from the repository's detected manifests.",
    sync: 'Refresh only the generated block in an existing AGENTS.md.',
    check: 'Verify an AGENTS.md file against the repository.',
  }[command];
  return `${intro}

Usage:
  agents-ready ${command} [directory] ${command === 'check' ? '[--json] [--strict] [--no-freshness]' : command === 'init' ? '[--force] [--dry-run]' : '[--dry-run]'}

Run "agents-ready --help" for all commands and options.
`;
}

function createStyler(enabled) {
  const wrap = (code) => (text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : String(text));
  return {
    green: wrap('32'),
    red: wrap('31'),
    yellow: wrap('33'),
    dim: wrap('2'),
    bold: wrap('1'),
  };
}

function parseCliArgs(argv) {
  if (argv.length === 0) {
    return { command: 'help' };
  }
  if (argv[0] === '--help' || argv[0] === '-h') {
    return { command: 'help' };
  }
  if (argv[0] === '--version' || argv[0] === '-v') {
    return { command: 'version' };
  }
  const command = argv[0];
  if (!['init', 'sync', 'check'].includes(command)) {
    return { error: `Unknown command: ${command}` };
  }
  const options = {
    force: false,
    dryRun: false,
    json: false,
    strict: false,
    freshness: true,
    help: false,
  };
  let directory = null;
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--force') {
      if (command !== 'init') {
        return { error: `--force is only valid for "init".` };
      }
      options.force = true;
      continue;
    }
    if (arg === '--dry-run') {
      if (command !== 'init' && command !== 'sync') {
        return { error: '--dry-run is only valid for "init" and "sync".' };
      }
      options.dryRun = true;
      continue;
    }
    if (arg === '--json') {
      if (command !== 'check') {
        return { error: '--json is only valid for "check".' };
      }
      options.json = true;
      continue;
    }
    if (arg === '--strict') {
      if (command !== 'check') {
        return { error: '--strict is only valid for "check".' };
      }
      options.strict = true;
      continue;
    }
    if (arg === '--no-freshness') {
      if (command !== 'check') {
        return { error: '--no-freshness is only valid for "check".' };
      }
      options.freshness = false;
      continue;
    }
    if (arg.startsWith('-')) {
      return { error: `Unknown option: ${arg}` };
    }
    if (directory !== null) {
      return { error: `Unexpected argument: ${arg}` };
    }
    directory = arg;
  }
  return { command, options, directory };
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function countCommands(repo) {
  return repo.groups.reduce((total, group) => total + group.commands.length, 0);
}

function runInit(root, options, io, style) {
  const file = path.join(root, 'AGENTS.md');
  if (fs.existsSync(file) && !options.force) {
    io.stderr.write(
      `${style.red('✖')} AGENTS.md already exists.\n` +
        '  Run "agents-ready sync" to refresh the managed block, or "agents-ready init --force" to replace the file.\n',
    );
    return 1;
  }
  const repo = detectRepository(root);
  const content = renderAgentsFile(repo);
  if (options.dryRun) {
    io.stdout.write(content);
    return 0;
  }
  fs.writeFileSync(file, content, 'utf8');
  io.stdout.write(`${style.green('✔')} Created AGENTS.md\n`);
  if (repo.groups.length === 0) {
    io.stdout.write(
      '  No supported project manifest was detected; the file is a skeleton to edit manually.\n',
    );
  } else {
    io.stdout.write(`  Stack: ${repo.stack.join(', ')}\n`);
    io.stdout.write(`  Commands: ${countCommands(repo)} detected\n`);
  }
  io.stdout.write('  Next: run "agents-ready check" to verify it.\n');
  return 0;
}

function runSync(root, options, io, style) {
  const file = path.join(root, 'AGENTS.md');
  if (!isFile(file)) {
    io.stderr.write(`${style.red('✖')} AGENTS.md not found. Run "agents-ready init" first.\n`);
    return 1;
  }
  const original = fs.readFileSync(file, 'utf8');
  const repo = detectRepository(root);
  let next;
  try {
    next = replaceManagedBlock(original, renderManagedBlock(repo));
  } catch (error) {
    io.stderr.write(`${style.red('✖')} ${error.message}\n`);
    return 1;
  }
  if (options.dryRun) {
    io.stdout.write(next);
    return 0;
  }
  if (next === original) {
    io.stdout.write(`${style.green('✔')} AGENTS.md is already up to date.\n`);
    return 0;
  }
  fs.writeFileSync(file, next, 'utf8');
  io.stdout.write(`${style.green('✔')} Updated the managed block in AGENTS.md.\n`);
  return 0;
}

function printCheckResult(result, io, style) {
  const lines = ['AGENTS.md'];
  const { summary } = result;
  const sectionsLine = `Sections: ${summary.sectionsFound}/${summary.sectionsExpected} present`;
  if (summary.sectionsFound === summary.sectionsExpected) {
    lines.push(`${style.green('✔')} ${sectionsLine}`);
  } else {
    lines.push(`${style.yellow('⚠')} ${sectionsLine}`);
  }
  lines.push(`${style.green('✔')} Commands checked: ${summary.checkedCommands}`);
  lines.push(`${style.green('✔')} Local links checked: ${summary.checkedLinks}`);

  if (result.issues.length === 0) {
    lines.push('', `${style.green('✔')} No issues found.`);
  } else {
    lines.push('', 'Issues:');
    for (const issue of result.issues) {
      const marker = issue.severity === 'error' ? style.red('✖') : style.yellow('⚠');
      const location = issue.line ? `line ${issue.line}: ` : '';
      lines.push(`  ${marker} ${location}${issue.message}`);
    }
    const errorLabel = summary.errors === 1 ? 'error' : 'errors';
    const warningLabel = summary.warnings === 1 ? 'warning' : 'warnings';
    lines.push('');
    if (summary.errors > 0) {
      lines.push(
        `${style.red('✖')} ${summary.errors} ${errorLabel}, ${summary.warnings} ${warningLabel}`,
      );
    } else if (result.strict) {
      lines.push(
        `${style.red('✖')} ${summary.warnings} ${warningLabel} (strict mode fails on warnings)`,
      );
    } else {
      lines.push(
        `${style.yellow('⚠')} ${summary.warnings} ${warningLabel} (use --strict to fail on warnings)`,
      );
    }
  }
  io.stdout.write(`${lines.join('\n')}\n`);
}

function runCheck(root, options, io, style) {
  const result = checkRepository(root, {
    strict: options.strict,
    freshness: options.freshness,
  });
  if (options.json) {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    printCheckResult(result, io, style);
  }
  return result.ok ? 0 : 1;
}

function runCli(argv, io = {}) {
  const cwd = io.cwd ?? process.cwd();
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const color =
    io.color ?? (Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && !process.env.TERM);
  const style = createStyler(color);
  const output = { cwd, stdout, stderr, color };
  const parsed = parseCliArgs(argv);

  if (parsed.error) {
    stderr.write(`${style.red('✖')} ${parsed.error}\nRun "agents-ready --help" for usage.\n`);
    return 2;
  }
  if (parsed.command === 'help') {
    stdout.write(HELP);
    return 0;
  }
  if (parsed.command === 'version') {
    stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (parsed.options.help) {
    stdout.write(commandHelp(parsed.command));
    return 0;
  }

  const root = path.resolve(cwd, parsed.directory ?? '.');
  if (!isDirectory(root)) {
    stderr.write(`${style.red('✖')} Directory not found: ${root}\n`);
    return 1;
  }

  try {
    if (parsed.command === 'init') {
      return runInit(root, parsed.options, output, style);
    }
    if (parsed.command === 'sync') {
      return runSync(root, parsed.options, output, style);
    }
    return runCheck(root, parsed.options, output, style);
  } catch (error) {
    stderr.write(`${style.red('✖')} ${error.message}\n`);
    return 1;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  const exitCode = runCli(process.argv.slice(2), {
    cwd: process.cwd(),
    stdout: process.stdout,
    stderr: process.stderr,
  });
  process.exitCode = exitCode;
}

export { runCli };
