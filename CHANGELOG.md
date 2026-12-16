# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
starting with the 1.0.0 release.

## [Unreleased]

## [0.1.0] - 2026-12-16

### Added

- `agents-ready init` to detect Node.js, Python, Rust, Go, and Make projects
  and generate an `AGENTS.md` with real setup and verification commands.
- `agents-ready sync` to refresh only the marked managed block while preserving
  maintainer-written notes outside it.
- `agents-ready check` to validate recommended sections, shell commands in
  fenced code blocks, relative Markdown links, and managed-block freshness.
- Command validation for npm/pnpm/yarn/bun scripts, Node.js entry points and
  `--test`, shell script paths, Make targets, Python tools and manifests,
  Cargo, Go, workspace-safe `cd` sequences, and simple command chaining.
- Warning for package-manager mismatches, missing recommended sections, no
  verifiable commands, and stale generated blocks.
- `--json`, `--strict`, `--dry-run`, `--force`, and `--no-freshness` options
  with documented exit codes.
- Zero-dependency CLI using Node.js built-ins only.
- Node.js test suite using the built-in test runner, plus a composite GitHub
  Action, CI workflow across Node.js 20, 22, and 24, issue templates, and
  Dependabot configuration.
- English and Simplified Chinese documentation, contributor guide, security
  policy, code of conduct, and roadmap.
