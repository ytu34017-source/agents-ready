# agents-ready

**让 `AGENTS.md` 始终与仓库保持一致。**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19-339933.svg)](package.json)

English documentation: [README.md](README.md)

`agents-ready` 是一个零运行时依赖的命令行工具，用来生成和校验面向编程智能体的
`AGENTS.md`。它读取仓库里真实的 manifest，生成确实存在的安装与验证命令，并检查现有文档是否已经和项目脱节。

## 主要功能

- **`init`**：检测项目技术栈，生成包含项目概览、安装步骤、命令表、协作约定和验证清单的 `AGENTS.md`。
- **`sync`**：只刷新 `agents-ready` 标记块中的内容，保留标记块外面由维护者编写的说明。
- **`check`**：校验推荐的章节、代码块中的 shell 命令、相对链接，以及生成块是否过期；支持人类可读输出和 JSON。

所有检查均为静态分析。`agents-ready` 不会执行发现的命令，也不会发起网络请求。

## 支持的项目类型

| 生态    | 检测依据                                                                 | 生成的命令来源                                                           |
| ------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Node.js | `package.json`、lockfile、`packageManager`                               | `dev`、`build`、`test`、`e2e`、`lint`、`typecheck`、格式化、`check` 脚本 |
| Python  | `pyproject.toml`、`requirements.txt`、`setup.py`、`setup.cfg`、`Pipfile` | 声明了依赖时生成 `pytest`、`ruff`、`mypy` 命令                           |
| Rust    | `Cargo.toml`                                                             | Cargo 的 build、test、clippy、fmt 命令                                   |
| Go      | `go.mod`                                                                 | `go build`、`go test`                                                    |
| Make    | `GNUmakefile`、`Makefile`、`makefile`                                    | 检测到的 build、test、lint 和验证目标                                    |

一个仓库可以同时包含多种技术栈。v0.1.0 只从仓库根目录检测，不会自动展开 monorepo 中嵌套的包。

## 安装

需要 **Node.js 20.19 或更新版本**。

`agents-ready` 尚未发布到 npm。可以从源码运行：

```bash
git clone https://github.com/ytu34017-source/agents-ready.git
cd agents-ready
npm ci
npm link
```

执行 `npm link` 后可以直接使用 `agents-ready` 命令；也可以不链接，直接运行：

```bash
node src/cli.js --help
```

## 快速开始

```bash
cd path/to/your/project

agents-ready init
agents-ready check --strict

git add AGENTS.md
git commit -m "docs: add AGENTS.md"
```

请像审查其他文档一样审查生成的 `AGENTS.md`。当 manifest 或脚本变化时：

```bash
agents-ready sync
agents-ready check
```

`sync` 只修改 `<!-- agents-ready:start -->` 和 `<!-- agents-ready:end -->` 之间的内容；标记块之外的笔记会被保留。

## 命令

| 命令                     | 说明                                   |
| ------------------------ | -------------------------------------- |
| `agents-ready init`      | 在当前目录创建 `AGENTS.md`。           |
| `agents-ready sync`      | 刷新已有 `AGENTS.md` 中的生成块。      |
| `agents-ready check`     | 校验章节、命令、链接和生成块是否最新。 |
| `agents-ready --help`    | 显示帮助。                             |
| `agents-ready --version` | 显示版本号。                           |

所有命令都可以接受一个可选目录参数，例如 `agents-ready check ./packages/app`。

### 选项

| 选项             | 适用命令       | 含义                       |
| ---------------- | -------------- | -------------------------- |
| `--force`        | `init`         | 覆盖已有的 `AGENTS.md`。   |
| `--dry-run`      | `init`、`sync` | 只打印结果，不写入文件。   |
| `--json`         | `check`        | 输出机器可读的 JSON 报告。 |
| `--strict`       | `check`        | 把警告视为错误。           |
| `--no-freshness` | `check`        | 跳过生成块的新鲜度比较。   |

### 退出码

| 退出码 | 含义                                                  |
| ------ | ----------------------------------------------------- |
| `0`    | 成功；或 `check` 未发现错误（严格模式下也未发现警告） |
| `1`    | 命令失败；或 `check` 发现错误 / 严格模式下的警告      |
| `2`    | 命令行用法错误                                        |

## `check` 校验的内容

- **推荐章节**：文档应覆盖项目概览、安装、命令和验证。章节标题使用宽容的启发式匹配，不要求固定模板。
- **Shell 命令**：检查围栏代码块中的命令，支持 npm/pnpm/yarn/bun 脚本、`node` 入口和 `--test`、`bash`/`sh`/`zsh` 脚本路径、Make 目标、Python 工具和 manifest、Cargo、Go，以及代码块内的 `cd`。对于依赖管道、变量展开、占位符等无法安全验证的 shell 语法，会跳过而不是猜测。
- **相对链接**：Markdown 相对链接和引用定义必须指向目标仓库中存在的文件；外部 URL、锚点和绝对路径会被忽略。
- **新鲜度**：如果存在生成块，会根据当前 manifest 重新生成并与已提交的块比较；不一致会产生警告，并可通过 `agents-ready sync` 修复。

错误默认会导致 `check` 失败；警告（缺少推荐章节、没有可验证命令、生成块过期、包管理器不一致）只在 `--strict` 下导致失败。JSON 报告包含 `ok`、`strict`、`file`、`summary` 和 `issues`，其中每个 issue 包含 `severity`、`code`、`message`、`line`。

## 在 GitHub Actions 中使用

仓库根目录提供了一个 composite action。创建 tag 后可以这样使用：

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

该 action 接受 `path`（默认 `.`）、`strict`（默认 `true`）和 `freshness`（默认 `true`）。由于没有运行时依赖，它直接运行 CLI，不需要安装步骤。

## 已知限制

- 不会执行命令，因此无法判断工具是否已安装或命令在运行时是否成功。
- 只检测根目录的 manifest。嵌套包的命令可以手动写入；检查器仍会验证代码块中合法的 `cd` + 命令序列。
- Markdown 中的命令表不会被当作可执行命令解析。生成的文件会把同样的命令放进围栏验证代码块，检查器会校验这些命令。
- 标题匹配是启发式的；手写文档可能使用不同措辞，也可能因为结构特殊而产生不必要的警告。
- 新鲜度只覆盖生成块，不会把手写说明与仓库事实进行比较。

更完整的检测矩阵和校验规则见 [docs/how-it-works.md](docs/how-it-works.md)。

## 开发

```bash
npm ci
npm test
npm run lint
npm run format:check
npm run check:agents
```

CI 会在 Node.js 20、22、24 上运行测试，并检查 lint、格式和 `npm pack --dry-run` 的包内容。

欢迎贡献。请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，并遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开提交 issue。

## 项目状态

`agents-ready` 目前是 v0.1.0，仍在积极开发中。CLI 行为会尽量保持稳定，但 1.0 之前的版本可能调整生成的文案、警告规则和 JSON 字段。参见 [CHANGELOG.md](CHANGELOG.md) 和 [ROADMAP.md](ROADMAP.md)。

## 许可证

MIT，见 [LICENSE](LICENSE)。
