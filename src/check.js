import fs from 'node:fs';
import path from 'node:path';
import { lintCommands } from './commands.js';
import { detectRepository } from './detect.js';
import { START_MARKER, extractManagedBlock, renderManagedBlock } from './render.js';

const REQUIRED_SECTIONS = [
  { id: 'overview', label: 'Overview', pattern: /overview|\babout\b|project|snapshot/i },
  { id: 'setup', label: 'Setup', pattern: /setup|install|getting started|quick start/i },
  { id: 'commands', label: 'Commands', pattern: /command|script|development|workflow|test/i },
  { id: 'verification', label: 'Verification', pattern: /verif|quality|check|test/i },
];

const LINK_REGEX = /!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const LINK_DEFINITION_REGEX = /^\s{0,3}\[[^\]]+\]:\s*(\S+)/;

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function countLine(content, index) {
  return content.slice(0, index).split('\n').length;
}

function scanMarkdown(content) {
  const lines = content.split('\n');
  const headings = [];
  const links = [];
  let inFence = false;
  let fenceCharacter = '';
  let fenceLength = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!inFence) {
      const opening = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (opening) {
        inFence = true;
        fenceCharacter = opening[1][0];
        fenceLength = opening[1].length;
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (heading) {
        headings.push(heading[2].trim());
      }
      LINK_REGEX.lastIndex = 0;
      let match;
      while ((match = LINK_REGEX.exec(line)) !== null) {
        links.push({ target: match[1] ?? match[2], line: index + 1 });
      }
      const definition = line.match(LINK_DEFINITION_REGEX);
      if (definition) {
        links.push({ target: definition[1], line: index + 1 });
      }
      continue;
    }
    const closing = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/);
    if (closing && closing[1][0] === fenceCharacter && closing[1].length >= fenceLength) {
      inFence = false;
    }
  }
  return { headings, links };
}

function shouldSkipLink(target) {
  if (!target || target.startsWith('#') || target.startsWith('/')) {
    return true;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) {
    return true;
  }
  if (target.includes('{{') || target.includes('}}') || target.includes('${')) {
    return true;
  }
  return false;
}

function validateLinks(content, rootDir, issues) {
  const { links } = scanMarkdown(content);
  let checked = 0;
  for (const link of links) {
    if (shouldSkipLink(link.target)) {
      continue;
    }
    const withoutFragment = link.target.split('#')[0].split('?')[0];
    if (!withoutFragment) {
      continue;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(withoutFragment);
    } catch {
      decoded = withoutFragment;
    }
    checked += 1;
    const resolved = path.resolve(rootDir, decoded);
    const relative = path.relative(rootDir, resolved);
    const outside = relative.startsWith('..') || path.isAbsolute(relative);
    if (outside || !fs.existsSync(resolved)) {
      issues.push({
        severity: 'error',
        code: 'broken-link',
        message: `Broken local link: "${link.target}".`,
        line: link.line,
      });
    }
  }
  return checked;
}

function missingFileResult(strict) {
  return {
    ok: false,
    strict: Boolean(strict),
    file: 'AGENTS.md',
    summary: {
      errors: 1,
      warnings: 0,
      checkedCommands: 0,
      checkedLinks: 0,
      sectionsFound: 0,
      sectionsExpected: REQUIRED_SECTIONS.length,
      managedBlock: false,
    },
    issues: [
      {
        severity: 'error',
        code: 'missing-agents-file',
        message: 'AGENTS.md not found. Run "agents-ready init" to create one.',
        line: null,
      },
    ],
  };
}

export function checkAgentsContent(content, repo, options = {}) {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const strict = Boolean(options.strict);
  const issues = [];
  const { headings } = scanMarkdown(normalized);

  let sectionsFound = 0;
  for (const section of REQUIRED_SECTIONS) {
    if (headings.some((heading) => section.pattern.test(heading))) {
      sectionsFound += 1;
    } else {
      issues.push({
        severity: 'warning',
        code: 'missing-section',
        message: `Missing recommended section: ${section.label}.`,
        line: null,
      });
    }
  }

  const commandResult = lintCommands(normalized, repo.root);
  issues.push(...commandResult.issues);
  if (commandResult.checked === 0) {
    issues.push({
      severity: 'warning',
      code: 'no-verifiable-commands',
      message: 'No verifiable shell commands found. Add the commands agents should run.',
      line: null,
    });
  }

  const checkedLinks = validateLinks(normalized, repo.root, issues);

  let managedBlock = false;
  if (options.freshness !== false) {
    const managed = extractManagedBlock(normalized);
    if (managed.found) {
      managedBlock = true;
      if (!managed.valid) {
        issues.push({
          severity: 'warning',
          code: 'invalid-managed-block',
          message:
            'Managed block markers are malformed; "agents-ready sync" cannot update this file.',
          line: null,
        });
      } else {
        const expected = renderManagedBlock(repo).trim();
        if (managed.block !== expected) {
          issues.push({
            severity: 'warning',
            code: 'stale-managed-block',
            message: 'The managed block is out of date. Run "agents-ready sync".',
            line: countLine(normalized, normalized.indexOf(START_MARKER)),
          });
        }
      }
    }
  }

  const severityRank = { error: 0, warning: 1 };
  issues.sort((a, b) => {
    const bySeverity = severityRank[a.severity] - severityRank[b.severity];
    if (bySeverity !== 0) {
      return bySeverity;
    }
    return (a.line ?? 0) - (b.line ?? 0);
  });

  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    ok: errors === 0 && (!strict || warnings === 0),
    strict,
    file: 'AGENTS.md',
    summary: {
      errors,
      warnings,
      checkedCommands: commandResult.checked,
      checkedLinks,
      sectionsFound,
      sectionsExpected: REQUIRED_SECTIONS.length,
      managedBlock,
    },
    issues,
  };
}

export function checkRepository(root, options = {}) {
  const resolvedRoot = path.resolve(root);
  const repo = detectRepository(resolvedRoot);
  return checkFile(resolvedRoot, repo, options);
}

function checkFile(resolvedRoot, repo, options) {
  const filePath = path.join(resolvedRoot, 'AGENTS.md');
  if (!isFile(filePath)) {
    return missingFileResult(options.strict);
  }
  const content = fs.readFileSync(filePath, 'utf8');
  return checkAgentsContent(content, repo, { ...options, filePath });
}
