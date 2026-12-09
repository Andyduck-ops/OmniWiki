<div align="center">

# OmniWiki

**上下文驱动工作（Context-Driven Work）**

[English](README.md) · 简体中文

[![npm version](https://img.shields.io/npm/v/omniwiki?label=npm&color=cb3837)](https://www.npmjs.com/package/omniwiki)
[![GitHub stars](https://img.shields.io/github/stars/Andyduck-ops/OmniWiki?style=flat&label=GitHub)](https://github.com/Andyduck-ops/OmniWiki)
[![CI](https://github.com/Andyduck-ops/OmniWiki/actions/workflows/ci.yml/badge.svg)](https://github.com/Andyduck-ops/OmniWiki/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)

<img src="docs/assets/omniwiki-hero.svg" alt="OmniWiki：上下文驱动工作——为人与 AI Harness 设计的模块化零 Token 编译分形 Wiki" width="100%">

<sub>Git 里给人看的模块化 Markdown 脚手架；零 Token 确定性编译器，将有界上下文投影到 Claude Code、Codex、Cursor、Antigravity 与 Oh My Pi。</sub>

</div>

---

## 为什么选择上下文驱动工作

前沿模型很少因为缺少一套 15 步审批状态机而停摆，它们真正的失误大多来自**跨会话的项目上下文腐化**：

- 单层 `CLAUDE.md` / `MEMORY.md` 很快触顶截断，把仍在生效的铁律和过期历史混成一团。
- 让 Agent 自由发挥建目录，过不了几周就会长出互相重叠、无人能维护的文档丛林。
- 脱离原文的纯摘要在长程基准上会掉点 `11–17 pt`，只有通过 `sources:` 锚定工作区事实源才能守住精度。
- 面向弱模型设计的重型多阶段流程，会把大量人类注意力消耗在例行公事的审批仪式上。

OmniWiki 把问题清晰地拆成两层：

1. **人选的模块化脚手架（`wiki/`）**：从平铺根目录起步，或直接选用 4 套起步包与 8 个可组合模块（`timeline`、`reports`、`decisions`、`specs`、`architecture`、`knowhow`、`experiments`、`tasks`）。每个目录都自带可直接落笔的 `_template.md` 和**双向排他路由 `description`**——既写明这里放什么，也写明相似主题该去哪。
2. **零 Token 确定性编译器（`omniwiki compile`）**：毫秒级扫描 YAML frontmatter，自动重建每一层 `index.md`、在目录顶部链接 `_template.md`、为超过 `10 KB` 的文档维护行号大纲、收集 `[[wikilink]]` 反向链接、执行 `Wiki Brief` 晋升门禁、将 `_recent.md` 连续性日志裁至 20 行以内，并把淘汰或被替代的节点自动归档到 `.inactive/`——全程 **0 LLM Token**。

### 方案对比

| 维度 | OmniWiki | 单层 `CLAUDE.md` / `MEMORY.md` | 重型多阶段工作流 | 纯规格驱动开发（SDD） |
| :--- | :--- | :--- | :--- | :--- |
| **超过 15 个主题后的扩展性** | 多级 `index.md` 分形路由树（工作集硬顶 `≤7,200` 字符） | 线性膨胀，静默截断，新旧规则混杂 | 靠独立任务/阶段目录拆分，目录维护成本高 | 规格文档本身可扩展，但不承载长期踩坑与运行记忆 |
| **人类注意力开销** | 低——只在存在未决 `DEC-*` 或真实取舍时升级给人类 | 初期极低；后期人工清理成本高 | 高——多道阶段门禁、评审仪式与交接表单 | 中等——每次变更前都要维护完整规格 |
| **非代码项目协作** | 原生覆盖并行排期 `timeline/`、里程碑 `reports/`、实验 `experiments/`、避坑 `knowhow/` | 非结构化散文 | 大多围绕软件研发流水线定制 | 聚焦软件接口规格与验收场景 |
| **事实精度与防漂移** | 只存派生认知 + `sources:` 原文指针按需回查 | 容易抄录过期细节且无出处 | 认真维护时较高，但同步开销大 | 规格口径准确，较少记录负面经验与实验结论 |
| **多 Harness 复用** | 单一真源，`omniwiki sync` 一键同步到 5 个 Harness | 按工具手工复制，极易漂移 | 往往依赖专用运行时或重型平台插件 | 文档本身可移植，但缺少开局上下文自动注入 |

---

## 系统架构

```mermaid
flowchart LR
  subgraph Scaffolds["wiki/ 模块化人类脚手架"]
    Mod["按需组合目录 (_template.md)"]
    Nodes["OKF v0.2 节点 + sources: 指针"]
  end

  Compiler["omniwiki compile (零 Token 确定性编译器)"]

  subgraph WorkingSet["Working Set (≤7,200 字符)"]
    Brief["Wiki Brief (≤2,000)"]
    Recent["_recent.md (≤700 / 20 行)"]
    RootIdx["根路由索引 (≤4,400)"]
  end

  subgraph Harnesses["5 个 AI Harness (单一真源投影)"]
    Claude["Claude Code"]
    Codex["Codex"]
    Cursor["Cursor"]
    Antigravity["Antigravity"]
    OMP["Oh My Pi (OMP)"]
  end

  GroundTruth["工作区事实源 (代码、测试、原始数据)"]

  Mod --> Compiler
  Nodes --> Compiler
  Compiler --> WorkingSet
  WorkingSet --> Harnesses
  Harnesses -.->|"sources: 按需回查原文"| GroundTruth
  GroundTruth -.->|"提炼决策与踩坑"| Nodes
```

---

## 60 秒上手

### 1. 安装

全局安装 CLI（也可项目本地安装 `npm install -D omniwiki`——生成的 Hook 会优先查找项目本地的 `node_modules/.bin/omniwiki`，再回退到全局 `PATH`）：

```bash
npm install -g omniwiki
```

如果只想单独安装 `/omniwiki` 与 `omniwiki-work` 两个 Skill，可直接从仓库规范目录 `skills/` 拉取：

```bash
npx skills add Andyduck-ops/OmniWiki
```

### 2. 直接输入 `omniwiki` 启动交互工作台（零子命令记忆负担）

```bash
cd <your-project>
omniwiki
```

直接运行 **`omniwiki`** 即可启动**中英双语交互式 TUI**（中文环境自动默认中文，任意界面按 **`L`** 随时切换中 / 英文并保存到 `.omniwiki.json`）：

- **新项目 → 2 步极简向导**：默认静默建在 `wiki/`（需要改目录时按 **`D`** 即可），第 1 步选项目场景（软件开发 / 科研大项目冲刺 / 极简起步 / 全家桶 / 自己挑选目录），第 2 步确认已自动检测到的 AI 工具，自动完成脚手架、适配器同步、索引编译与体检。
- **已初始化项目 → 实时管理面板**：顶部一目了然展示项目状态、健康度、活跃文档/目录数与开局上下文预算条（`已用 / 7,200`），方向键即可完成**刷新编译索引**、**项目体检（支持 `[F]` 一键修复）**、**浏览 Wiki 文档与模板**、**添加模板目录**、**配置 AI 工具**以及**预览 `<wiki-working-set>`**。
- **CI / 管道安全**：在非交互终端（non-TTY）下运行 `omniwiki` 会直接打印帮助信息并退出 `0`，绝不卡住脚本。

也可以继续使用所有非交互命令行子命令（适合脚本与 CI）：

```bash
omniwiki init --preset engineering --harnesses claude,codex,cursor,antigravity,omp --yes
```

### 3. 真实的 `wiki/` 目录结构

下面第 3–5 步均直接取自 **OmniWiki 仓库自身**（以自定义模块 `specs`、`decisions`、`architecture`、`knowhow`、`timeline`、`reports` 初始化）。一切都是普通的 Git 可追踪 Markdown，没有任何隐藏数据库：

```text
wiki/
├── index.md                                    # 编译生成的根路由索引
├── _recent.md                                  # 滚动 ≤20 行工作连续性日志
├── architecture/
│   ├── index.md                                # 双向排他路由说明 + 节点列表
│   ├── _template.md                            # 目录脚手架模板（不计入活跃节点数）
│   └── materializer-and-adapters.md
├── decisions/
│   ├── index.md
│   ├── _template.md
│   └── core--single-source-ts-architecture--2026-12-07.md
├── knowhow/
│   ├── index.md
│   └── _template.md
├── reports/
│   ├── index.md
│   └── _template.md
├── specs/
│   ├── index.md
│   └── _template.md
└── timeline/
    ├── index.md
    └── _template.md
```

### 4. 用 `omniwiki doctor` 检查健康度

`omniwiki doctor` 以严格只读方式核查配置、Wiki 编译状态、Harness 适配器与 CLI 解析路径：

```text
$ omniwiki doctor
OmniWiki doctor (/path/to/OmniWiki, wiki: wiki/)
  ✓ [config] .omniwiki.json valid (wikiDir: wiki, preset: custom, modules: specs, decisions, architecture, knowhow, timeline, reports, harnesses: claude, codex, cursor, antigravity, omp)
  ✓ [wiki] wiki/ healthy (2 active nodes, 7 directories)
  ✓ [adapters] Adapters healthy (universal + claude, codex, cursor, antigravity, omp)
  ✓ [cli] omniwiki CLI resolvable from project (bin/omniwiki.js)
```

### 5. 每次会话自动注入的 `<wiki-working-set>`

会话启动时，Harness Hook 调用 `omniwiki context --format <harness>`，将精炼操作规则与不超过 `7,200` 字符的 `<wiki-working-set>` 注入上下文：

```markdown
<wiki-working-set>
## Wiki Brief (verified invariants)
- **Single-source TypeScript architecture without heavy workflow gates**: Why OmniWiki uses pure TS + zero-token materializer + single-source multi-harness projection instead of TS+Python runtimes and QbD/multi-stage ceremony. ([decisions/core--single-source-ts-architecture--2026-12-07.md](decisions/core--single-source-ts-architecture--2026-12-07.md))

## Continuity (_recent.md)
[OmniWiki]
- Initialized OmniWiki at `wiki/`.

## Root routing index
### OmniWiki — wiki
- [Architecture & Ownership](architecture/index.md) `[1]` — Durable component boundaries, single state owners, cross-module interfaces, and system invariants; why an option was chosen goes to ../decisions/ and recurring operational traps go to ../knowhow/.
- [Decision Records](decisions/index.md) `[1]` — Durable why behind choices — chosen option, rejected alternatives, constraints, and confirmation check (one question per file: <context>--<question>--<YYYY-MM-DD>.md); active behavior contracts go to ../specs/ and debugging pitfalls go to ../knowhow/.
- [Knowhow & Pitfalls](knowhow/index.md) `[0]` — Verified root-cause patterns, dead ends that failed, environment traps, and repeatable verification recipes (negative knowledge); module ownership goes to ../architecture/ and formal contracts go to ../specs/.
- [Reports & Milestone Briefs](reports/index.md) `[0]` — Human-facing milestone reports, stakeholder progress briefs, and deliverable summaries citing workspace ground truth via sources; live parallel schedules go to ../timeline/ and raw logs stay in workspace artifacts.
- [Behavior & Interface Specs](specs/index.md) `[0]` — Externally observable behavior contracts, CLI/API specifications, and acceptance scenarios that MUST hold; internal module boundaries go to ../architecture/ and design trade-offs go to ../decisions/.
- [Timeline & Work Packages](timeline/index.md) `[0]` — Active project-level parallel schedule (SCHEDULE.md), resource swimlanes, stage gates, open decision queue (DEC-*), and bounded work-package spec cards; stakeholder rollups go to ../reports/ and settled durable choices go to ../decisions/.
- [Materializer, Content Source, and Multi-Harness Projection Boundaries](architecture/materializer-and-adapters.md) — Ownership boundaries across src/core/ (zero-IO fractal compiler), src/content/ (single source of truth), src/adapters/ (5-harness generator), and wiki/ (user-owned Markdown).
- [Single-source TypeScript architecture without heavy workflow gates](decisions/core--single-source-ts-architecture--2026-12-07.md) — Why OmniWiki uses pure TS + zero-token materializer + single-source multi-harness projection instead of TS+Python runtimes and QbD/multi-stage ceremony.
</wiki-working-set>
```

---

## 起步包与 8 个可组合模块

在交互式 `omniwiki` 工作台里可直接选择起步场景或 **自己挑选目录**，非交互模式可传 `--preset <id>` 或 `--modules <a,b,...>`；后续随时可以在管理面板（**添加模板目录**）或通过 `omniwiki add <module...>` 追加模块。

| `--preset` 取值 | 包含模块 | 适用场景 |
| :--- | :--- | :--- |
| **`minimal`** | *（平铺 `wiki/` 根目录 + `_recent.md`）* | 小型项目（`≤12` 篇活跃节点默认直接平铺） |
| **`engineering`** | `specs`、`decisions`、`architecture`、`knowhow`、`tasks` | 软件产品、后端服务与基础库研发 |
| **`research`** | `timeline`、`reports`、`experiments`、`decisions`、`knowhow` | 长程科研攻坚、论文实验与多资源并行战役 |
| **`full`** | 全部 8 个模块 | 跨职能大型工程与研究项目 |

> **关于自定义模块组合**：命令行没有 `--preset custom` 参数。交互式运行 `omniwiki` 时可在向导中直接选择 **自己挑选目录**（或随时在管理面板 / 通过 `omniwiki add` 追加目录），非交互模式则传入 `--modules timeline,decisions,knowhow --yes`。自定义组合以及后续追加目录偏离起步包后，`.omniwiki.json` 会如实记录 `"preset": "custom"`。

### 8 个可组合模块

| 模块 | 承载内容 | 内置 `_template.md` 工程纪律 |
| :--- | :--- | :--- |
| **`timeline/`** | 项目级并行总排期（`SCHEDULE.md`）与单任务规格卡（`<ID>_<slug>.md`） | 同一模板双视图对齐（视图 A 总排期 + 视图 B 工作包卡）；按物理稀缺资源切分并行泳道；阶段门禁与降级裁剪顺序；未决决策队列（`DEC-*`）；强制使用 `[Measured]` / `[Pending-Pilot]` / `[Rough]` 三类估算标签，严禁拍脑袋编造工期或成本，批量任务必须先跑 `X.0` 最小校准试点再放行主批次；配 `Consumes -> Produces` 可执行验收命令与 RAID 止损降级表 |
| **`reports/`** | 面向人的里程碑汇报、阶段进度简报与评审回复 | 开篇 TL;DR + 待拍板的阻塞 `DEC-*`、已完成与验收证据表、经 `sources:` 回链工作区原件的量化指标、头部风险与下一阶段重点 |
| **`decisions/`** | 长期架构与设计决策依据（`<context>--<question>--<YYYY-MM-DD>.md`） | MADR 4.0.0 精简结构：问题背景、备选方案、决策结果与代价、必填 `Confirmation` 核验项，支持 `supersedes:` 自动归档旧决策 |
| **`specs/`** | 对外可观测的行为契约与 CLI/API 规格 | `SHALL`/`MUST` 约束条款、`WHEN`/`THEN` 验收场景、非目标边界与可执行验证命令 |
| **`architecture/`** | 子系统职责边界、单一状态归属、数据流与核心不变量 | 职责与非职责清单、状态/接口单一 Owner 表、不可违背的不变量及已知扩展上限 |
| **`knowhow/`** | 经过核实的根因模式、负知识踩坑与可复现验证配方 | 结论/操作配方置顶、实测根因与证据、适用边界与反例；二次复发时支持标出 `Enforcement candidate:` 转为自动化检查 |
| **`experiments/`** | 受控对比实验、试点校准、止损规则与实测结论 | 可证伪假设、运行前锁定的控制变量、试点成本与排除口径、含不一致胜负与单次成功成本的结果表、诚实记录失败与超时，给出 `keep \| reject \| narrow \| repeat \| stop` 裁决 |
| **`tasks/`** | 有界短期工作简报与交接记录 | 目标与不碰范围、可执行验证计划、结构化交接与提炼候选；完成后把长期经验沉淀至对应领域目录并标 `status: archived`，自动移入 `.inactive/` |

---

## 单一真源 → 5 个 AI Harness

OmniWiki 只维护**一份**规范操作契约（`src/content/rules.ts`）和**两个**精简 Skill（`skills/omniwiki/SKILL.md` 与 `skills/omniwiki-work/SKILL.md`），内置「零废话提问纪律」：*先静默读现有文件，只在答案会改变下一步行动时才发问，有真选择时给出 2–3 个具体方案与明确推荐*。

执行 `omniwiki init` 或 `omniwiki sync` 会把这份真源无损投影到你选定的各个 Harness：保留你手写的文档、既有 Hook 与 TOML 段落；生成的跨平台 Hook 会优先解析项目本地的 `node_modules/.bin/omniwiki` 或 `node_modules/omniwiki/bin/omniwiki.js`，即使没做全局安装也不会触发 `exit 127`：

| 目标 | 生成 / 同步的文件 | 会话上下文注入方式 |
| :--- | :--- | :--- |
| **通用基线** *（始终同步）* | `AGENTS.md` *（托管块）* + `.agents/skills/{omniwiki,omniwiki-work}/SKILL.md` | 所有支持 AGENTS 规范的工具原生发现 |
| **Claude Code**（`claude`） | `.claude/settings.json` + `.claude/skills/{omniwiki,omniwiki-work}/SKILL.md` + `CLAUDE.md` | `SessionStart`（`startup\|clear\|compact`）→ `omniwiki context --format claude` |
| **Codex**（`codex`） | `.codex/hooks.json` + `.codex/config.toml` *（根层级 `project_doc_fallback_filenames`，复用 `.agents/skills/`）* | `SessionStart`（`^(startup\|clear\|compact)$`）→ `omniwiki context --format codex` |
| **Cursor**（`cursor`） | `.cursor/hooks.json` + `.cursor/rules/omniwiki.mdc` | `sessionStart` → `omniwiki context --format cursor` |
| **Antigravity**（`antigravity`） | `.agents/hooks.json` *（原生读取 `AGENTS.md` 与 `.agents/skills/`）* | `omniwiki.SessionStart` → `omniwiki context --format antigravity` |
| **Oh My Pi**（`omp`） | `.omp/extensions/omniwiki.ts` *（包同时导出 `./omp/extension`，复用 `.agents/skills/`）* | `session_start` / `session_compact` / `before_agent_start` → `omniwiki context --format plain` |

---

## CLI 命令速查

所有子命令与参数与 `omniwiki --help` 完全一致：

| 命令 | 选项 | 作用 |
| :--- | :--- | :--- |
| `omniwiki` | `--lang <zh\|en>` | 启动中英双语交互式 TUI（新项目自动进入 2 步初始化向导，已有项目进入实时管理面板；非交互终端下安全输出帮助） |
| `omniwiki init` | `--preset <minimal\|engineering\|research\|full>`、`--modules <a,b,...>`、`--harnesses <list\|all\|none>`、`--lang <zh\|en>`、`-y, --yes` | 交互模式下进入 2 步初始化向导，或非交互按起步包 / 自选模块初始化 `wiki/` 并同步已选 Harness 适配器 |
| `omniwiki add <module...>` | *（支持全局选项）* | 向现有 `wiki/` 追加一个或多个模板模块（支持空格或逗号分隔） |
| `omniwiki compile` | `--check`、`--json` | 零 Token 确定性编译 `index.md`、`>10 KB` 大纲、`_recent.md` 裁剪与 `.inactive/` 归档；`--check` 只检查不写入，发现待更新或诊断项时返回退出码 `1` |
| `omniwiki context` | `--format <plain\|claude\|codex\|cursor\|antigravity>`、`--no-compile` | 输出操作规则 + 编译后的 `<wiki-working-set>`（默认 `plain`；`--no-compile` 纯只读扫描） |
| `omniwiki sync` | `--harnesses <list\|all\|none>` | 从单一真源重新生成通用及已选 Harness 适配器（可顺带更新 Harness 列表） |
| `omniwiki doctor` | `--json` | 只读检查 `.omniwiki.json`、`wiki/` 树、适配器与 CLI 可解析性（任意一项 warn/error 即返回 `1`） |
| `omniwiki list` | `-h, --help`、`-v, --version` | 列出全部起步包、模板模块与支持的 Harness |

**全局选项**（适用于工作区命令）：`--cwd <path>`、`--wiki-dir <path>`、`-h, --help`、`-v, --version`。

```bash
# 非交互在子目录初始化自定义模块
omniwiki init --modules timeline,decisions,knowhow --wiki-dir docs/wiki --cwd . --yes

# 随项目演进追加模块
omniwiki add reports experiments

# CI / 提交前只读门禁（不写文件，有过期索引或诊断即返回 1）
omniwiki compile --check --json
omniwiki doctor --json

# 切换需要维护的 Harness 并同步适配器
omniwiki sync --harnesses claude,codex
```

---

## 四条机械约定与精确预算

编译器只认**四个**机械保留名；其余目录命名、嵌套深度、`type` 与 `tags` 全部开放自由定义：

1. **`index.md`** — 目录路由节点。只需维护顶部 YAML frontmatter（`title`、双向排他 `description`、`tags`），生成标记以下列表由编译器确定性重建；遇到损坏 YAML 会报 `invalid_frontmatter` 并原样保留文件，绝不静默覆盖。
2. **`_recent.md`** *（仅限根目录）* — 滚动连续性日志，记录做到哪一步以及下一步动作，超过 `20` 行自动裁剪保留最新条目。
3. **`_*.md`** — 目录脚手架模板（如 `_template.md`），不计入活跃节点数，并自动链接在 `<dir>/index.md` 顶部。
4. **`.inactive/`** — 自动归档目录。凡是标为 `status: deprecated | superseded | archived` 或被其他活跃节点 `supersedes:` 指向的文档，编译时自动移入此处；点号开头路径自动排除出活跃遍历。

### `Wiki Brief` 晋升门禁

单次未经核实的观察不能直接挤进开局常驻的 `## Wiki Brief`。节点标记 `pinned: true` 时，必须至少满足以下条件之一才会被放行：
- `generated.by: user`
- `sources` 包含 `≥ 2` 条独立出处
- 存在 `verified`（`verified.by`）字段

否则 `omniwiki compile` 会报出 `pin_rejected` 并将该节点留在 `Wiki Brief` 之外。

### 硬预算参数（`src/core/contract.ts`）

| 预算项 | 上限 | 用途 |
| :--- | :---: | :--- |
| **`workingSetChars`** | `7,200` 字符 | `<wiki-working-set>` 总上限（叠加约 2.5 KB 操作规则后仍稳低于 Claude Code 的 10,000 字符 `SessionStart` 预览截断线） |
| **`pinnedChars`** | `2,000` 字符 | `## Wiki Brief (verified invariants)` 上限 |
| **`continuityChars` / `continuityLines`** | `700` 字符 / `20` 行 | `## Continuity (_recent.md)` 上限 |
| **`rootIndexChars`** | `4,400` 字符 | `## Root routing index` 上限 |
| **`flatRootMaxNodes`** | `12` 篇 | 根索引平铺展示活跃节点的上限 |
| **`overcrowdedChildren`** | `15` 篇直接子节点 | 超出后触发 `directory_overcrowded` 并在上下文给出 `/omniwiki` 拆分提示 |
| **`outlineBytes`** | `10 KB`（`10,240` 字节） | 单篇超过此体积时自动维护顶部行号区间章节大纲 |

---

## 实证基础

OmniWiki 的分形编译器、`Working Set` 预算分配、晋升门禁与会话操作规则，均提炼自 `OmniMind-V2-wiki` 对底层「有溯源分形编译 Wiki」架构的受控基准评测：

#### 大语料检索与事实源回查基准

| 公开基准与规模 | 直接查原文 | 脱离原文的纯 Wiki | 编译分形树 + 原文回查 | 成本 / 效率变化 |
| :--- | :---: | :---: | :---: | :--- |
| **LongMemEval-V2** *（451 题，~3,600 万 Token）* | `74.5%` *（无记忆 `7.3%`）* | `57.0%–59.6%` | **`73.8%`** *（`p=1.0` 打平）* | `$0.024 / 105s` → `$0.0165 / 82s`（成本 **`-31%`**） |
| **SWE-QA-Pro** *（26 个代码仓，260 题）* | `91.8%` | `78.9%–79.7%` | **`90.4%`** *（打平）* | `$0.0156 / 126s` → `$0.0117 / 92s`（成本 **`-25%`**） |
| **SEC EDGAR 并购财报** *（44 份披露文件）* | `89.3%` | `87.1%–93.5%` | **`94.5%`** *（跨文档 `93.6%`）* | 工具调用 `9.5 → 5.2–7.3`；建库成本 `-24%` |
| **Harvey LAB 并购资料室** *（16 份合同，166 条细则）* | `87.8%` | `83.3%–83.7%` | **`86.4%`** *（无显著差异）* | 每份 `$0.064` |

#### 持续学习与会话操作规则优化

| 公开基准与规模 | 基线方案 | 消融 / 中间版本 | 完整架构 / 规则 | 稳定性 / 效率变化 |
| :--- | :---: | :---: | :---: | :--- |
| **CL-Bench 1.0** *（40 题留出集，含 Q20 改表迁移）* | 单层 `MEMORY.md`：`67.5%`（`0.550`） | 无 Brief 纯树：`0.487` | **Brief + 路由树 + 门禁：`82.5%`（`0.622`）** | 超时 `6 → 1`；相对 `MEMORY.md` `6` 独胜 / `0` 独败 |
| **SkillOpt `wiki_loop_v2`** *（Train 10 / Val 7 规则优化）* | 初始种子：`70.0%` / `85.7%` | Epoch 1：`100%` / `100%` *（2.10 / 3.00 次工具）* | **Epoch 2 规则：`100%` / `100%`** | 平均工具调用 Train **`-72.9%`**（`5.90 → 1.60`），Val **`-57.5%`**（`4.71 → 2.00`） |

落到 OmniWiki 产品设计上的三条直接结论：
- **摘要绝不与事实源断链**：大语料上脱离原文的纯 Wiki 准确率直降 `11–17 pt`；保留 `sources:` 指针按需回查原文，才能在追平直查精度的同时把查询成本压低 `25%–31%`。
- **不做无依据的 Tag 关联图谱**：受控 A/B 实验证实 Tag 关联图谱主任务均差为 `0.0`（95% CI `[-0.167, 0.167]`），因此 OmniWiki 只保留确定性目录 `description` 路由与显式 `[[wikilink]]`。
- **常驻 Brief 必须带晋升门禁**：在跨表结构迁移任务中，「Brief + 路由树 + 晋升门禁」较无 Brief 路由树高出 `+0.135`（95% CI `[+0.060, +0.220]`），题解率较单层 `MEMORY.md` 提升 `15 pt`（`82.5%` vs `67.5%`）。

---

## 参与贡献、变更日志与许可证

- **参与贡献**：见 [CONTRIBUTING.md](CONTRIBUTING.md)（架构分工、新增模板模块指南与本地验证命令）。
- **变更日志**：见 [CHANGELOG.md](CHANGELOG.md)。
- **许可证**：[MIT](LICENSE) © 2026 Andyduck-ops。
