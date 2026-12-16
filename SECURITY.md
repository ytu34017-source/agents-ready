# Security Policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1.0 | No        |

## Reporting a vulnerability

Please do **not** open a public issue for a security problem. Use GitHub's
private vulnerability reporting for this repository (the **Security** tab →
**Report a vulnerability**) if it is enabled. If you cannot use that channel,
contact the project maintainers privately through their GitHub profiles.

Include:

- the affected version and Node.js version;
- a minimal reproduction or proof of concept;
- the impact you believe is possible;
- any suggested fix or mitigation.

Reports will be acknowledged as soon as possible. This is a volunteer project,
so response times are best-effort; please allow time for investigation and a
coordinated fix before public disclosure.

## Scope

`agents-ready` reads manifests and Markdown files from a target directory and
prints text. It does not execute discovered commands, install dependencies from
the target repository, or make network requests. The most relevant classes of
issues are therefore:

- a maliciously crafted repository causing a crash, unbounded resource use, or
  unexpectedly broad filesystem access while `init`, `sync`, or `check` runs;
- incorrect shell tokenization that causes the checker to treat an unsafe
  command as verified;
- command-line argument handling that lets untrusted input change the intended
  file target;
- leakage of sensitive data from a target repository into generated output or
  diagnostic messages.

Vulnerabilities in the projects that `agents-ready` inspects, and issues that
require running arbitrary code from a target repository, are out of scope unless
they result from a flaw in `agents-ready` itself.

## Defensive expectations

- Treat `AGENTS.md` and all manifest content as untrusted input.
- Prefer skipping ambiguous shell syntax over executing or guessing about it.
- Keep the runtime free of network access and dynamic code execution.
- Do not include secrets or real credentials in tests, fixtures, or reports.
