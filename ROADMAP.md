# Roadmap

`agents-ready` aims to be the smallest trustworthy tool for keeping repository
instructions for coding agents accurate. The roadmap is directional, not a
commitment; priorities may change based on contributor and user feedback.

## Principles

- Correct and verifiable over broad and magical.
- No runtime dependencies and no network access.
- Never execute commands discovered in a target repository.
- Generated output must be reviewable by a human maintainer.
- Useful in CI with a single step.

## Near term

- Gather feedback from real repositories and fix false positives in command
  validation and heading detection.
- Publish the first npm release and a versioned GitHub Action.
- Add a `--version`/JSON schema note and more examples for CI and monorepos.
- Improve error messages for malformed markers and ambiguous shell syntax.

## Exploring

- Workspace-aware detection for nested packages, with explicit opt-in so large
  monorepos do not turn into a noisy scan.
- Optional project configuration for custom sections, custom command mappings,
  ignores, and validation severity.
- Validation of commands listed in Markdown tables, not only fenced code
  blocks.
- Additional detectors for ecosystems with simple, text-based manifests.
- A stable JSON output schema documented alongside the CLI.
- A GitHub Action on the Marketplace once the interface has settled.

## Non-goals

- Running generated or discovered commands.
- Sending repository contents to a hosted service.
- Replacing human-written architecture, security, or domain documentation.
- Auto-fixing arbitrary hand-written prose.
- Detecting every package manager or build system.

## 1.0 criteria

- CLI flags, exit codes, and JSON fields documented and stable.
- A supported-projects matrix with tested fixtures for each detector.
- Clear guidance for reporting false positives and security issues.
- CI passing on all supported Node.js release lines.
- A documented release and deprecation process.

## How to influence the roadmap

Open a focused issue with a repository example and the workflow you are trying
to support. Concrete false positives and reproducible gaps are more useful than
long wish lists. Contributions toward near-term items are welcome; read
[CONTRIBUTING.md](CONTRIBUTING.md) first.
