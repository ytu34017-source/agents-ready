# agents-ready

**Keep `AGENTS.md` true to your repository.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19-339933.svg)](package.json)

`agents-ready` is a zero-dependency command-line tool that generates and verifies
`AGENTS.md` files for coding agents. It reads the repository's real manifests,
writes setup and verification commands that actually exist, and checks whether
existing instructions have drifted away from the project.

AI coding agents work better when a repository explains how to install, build,
test, and lint it. Those instructions are easy to get wrong: a renamed npm
script, a removed Make target, or a stale command table sends an agent down the
wrong path. `agents-ready` turns repository facts into instructions and catches
the drift in CI.

## What it does

- **`init`** — detects the project's stacks and writes an `AGENTS.md` with a
  project snapshot, setup steps, command tables, working agreements, and a
  verification checklist.
- **`sync`** — regenerates only the marked `agents-ready` block, preserving
  maintainer-written notes outside the markers. It never overwrites your prose.
- **`check`** — validates an `AGENTS.md` against the repository: recommended
  sections, shell commands in fenced code blocks, relative links, and whether
  the generated block is still fresh. It reports human-readable output or JSON.

Everything is static analysis. `agents-ready` does not execute the commands it
finds and makes no network requests.

## Supported projects

| Ecosystem | Detected from                                                            | Generated command sources                                                   |
| --------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Node.js   | `package.json`, lockfiles, `packageManager`                              | `dev`, `build`, `test`, `e2e`, `lint`, `typecheck`, format, `check` scripts |
| Python    | `pyproject.toml`, `requirements.txt`, `setup.py`, `setup.cfg`, `Pipfile` | `pytest`, `ruff`, `mypy` when declared as dependencies                      |
| Rust      | `Cargo.toml`                                                             | Cargo build, test, clippy, and fmt commands                                 |
| Go        | `go.mod`                                                                 | `go build` and `go test`                                                    |
| Make      | `GNUmakefile`, `Makefile`, `makefile`                                    | Detected build, test, lint, and verification targets                        |

Multiple stacks in one repository are supported, and several project types can
contribute to the same `AGENTS.md`. Detection works from the repository root;
multi-package workspaces and nested manifests are not expanded automatically in
v0.1.0.

## Installation

Requires **Node.js 20.19 or newer**.

`agents-ready` is not published on npm yet. Run it from a checkout:

```bash
git clone https://github.com/ytu34017-source/agents-ready.git
cd agents-ready
npm ci
npm link
```

`npm link` puts `agents-ready` on your `PATH`. You can also skip the link and
run the CLI directly:

```bash
node src/cli.js --help
```

## Quick start

```bash
cd path/to/your/project

agents-ready init
agents-ready check --strict

git add AGENTS.md
git commit -m "docs: add AGENTS.md"
```

Commit the generated `AGENTS.md` and review it like any other documentation.
When manifests or scripts change, refresh the generated block:

```bash
agents-ready sync
agents-ready check
```

`sync` changes only the text between `<!-- agents-ready:start -->` and
`<!-- agents-ready:end -->`. Notes outside that block stay untouched.

Example output:

```text
$ agents-ready init
✔ Created AGENTS.md
  Stack: Node.js (npm), Make
  Commands: 7 detected
  Next: run "agents-ready check" to verify it.

$ agents-ready check
AGENTS.md
✔ Sections: 4/4 present
✔ Commands checked: 7
✔ Local links checked: 2

✔ No issues found.
```

## Commands

| Command                  | Description                                                        |
| ------------------------ | ------------------------------------------------------------------ |
| `agents-ready init`      | Create an `AGENTS.md` in the current directory.                    |
| `agents-ready sync`      | Refresh the generated block in an existing `AGENTS.md`.            |
| `agents-ready check`     | Validate sections, commands, links, and generated-block freshness. |
| `agents-ready --help`    | Show global help.                                                  |
| `agents-ready --version` | Print the CLI version.                                             |

All commands accept an optional directory argument, for example
`agents-ready check ./packages/app`.

### Options

| Option           | Applies to     | Meaning                                        |
| ---------------- | -------------- | ---------------------------------------------- |
| `--force`        | `init`         | Replace an existing `AGENTS.md`.               |
| `--dry-run`      | `init`, `sync` | Print the result without writing a file.       |
| `--json`         | `check`        | Print a machine-readable report.               |
| `--strict`       | `check`        | Treat warnings as errors.                      |
| `--no-freshness` | `check`        | Skip the generated-block freshness comparison. |

### Exit codes

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | Success, or `check` found no errors (and no warnings in strict mode) |
| `1`  | Command failed, or `check` found errors / strict-mode warnings       |
| `2`  | Invalid command-line usage                                           |

## What `check` validates

- **Recommended sections** — the document should cover the project overview,
  setup, commands, and verification. These are matched with forgiving heading
  heuristics, not an exact template.
- **Shell commands** — commands in fenced code blocks are inspected. The checker
  understands npm/pnpm/yarn/bun scripts, `node` entry points and `--test`,
  `bash`/`sh`/`zsh` script paths, Make targets, Python tools and manifests,
  Cargo, Go, and `cd` changes within a block. Commands that rely on shell
  features it cannot verify safely (pipes, variable expansion, placeholders) are
  skipped rather than guessed at.
- **Local links** — relative Markdown links and link definitions must point to
  existing files in the target repository. External URLs, anchors, and absolute
  paths are ignored.
- **Freshness** — if the managed block exists, it is regenerated from the
  current manifests and compared with the committed block. A mismatch is a
  warning that `agents-ready sync` fixes.

Errors fail `check` by default. Warnings (missing recommended sections, no
verifiable commands, a stale generated block, or package-manager mismatch) only
fail with `--strict`. The JSON report contains `ok`, `strict`, `file`, `summary`,
and an `issues` array whose entries include `severity`, `code`, `message`, and
`line`.

## Use in GitHub Actions

The repository ships a composite action at its root. Tag a release and use:

```yaml
name: Check AGENTS.md

on:
  push:
  pull_request:

permissions:
  contents: read

jobs:
  agents-ready:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ytu34017-source/agents-ready@v0.1.0
        with:
          strict: 'true'
```

The action accepts `path` (default `.`), `strict` (default `true`), and
`freshness` (default `true`). It runs the CLI directly with no install step
because the package has no runtime dependencies.

## Limitations

- Commands are never executed, so the checker cannot tell whether a tool is
  installed or whether a command works at runtime.
- Only root-level manifests are detected. Commands for nested packages can be
  documented by hand; the checker still validates well-formed `cd` + command
  sequences in fenced code blocks.
- Command tables in Markdown are not parsed as executable commands. Generated
  repositories include the same commands in a fenced verification block, which
  the checker does validate.
- Heading matching is heuristic. A hand-written file can pass with different
  wording, and a strangely structured file can receive avoidable warnings.
- Freshness covers only the managed block. It does not compare hand-written
  prose with repository facts.

See [docs/how-it-works.md](docs/how-it-works.md) for the detection matrix,
validation rules, and design notes.

## Development

```bash
npm ci
npm test
npm run lint
npm run format:check
npm run check:agents
```

`npm run check:agents` runs `agents-ready check . --strict` against this
repository's own `AGENTS.md`. CI runs the test suite on Node.js 20, 22, and 24,
checks formatting and lint, and validates the package contents with
`npm pack --dry-run`.

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), and note that
this project follows a [Code of Conduct](CODE_OF_CONDUCT.md). For security
reports, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Project status

`agents-ready` is at v0.1.0 and under active development. CLI behavior is
intended to stay stable, but pre-1.0 releases may refine generated wording,
warning heuristics, and JSON fields. See [CHANGELOG.md](CHANGELOG.md) and
[ROADMAP.md](ROADMAP.md).

## License

MIT — see [LICENSE](LICENSE).
