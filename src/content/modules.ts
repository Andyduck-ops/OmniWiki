export interface WikiModuleSpec {
  id: string;
  title: string;
  summary: string;
  /** Two-way exclusive routing predicate: states both what belongs here and where look-alikes go. */
  description: string;
  tags: string[];
  /** Scaffolding templates (`_*.md`) written into `<wikiDir>/<id>/`. Excluded from active node counts. */
  templates: Record<string, string>;
}

export interface WikiPresetSpec {
  id: string;
  label: string;
  summary: string;
  modules: readonly string[];
}

export const WIKI_MODULES: readonly WikiModuleSpec[] = [
  {
    id: "timeline",
    title: "Timeline & Work Packages",
    summary: "Parallel schedule, resource swimlanes, open decisions (DEC-*), and pilot-calibrated work cards",
    description:
      "Active project-level parallel schedule (SCHEDULE.md), resource swimlanes, stage gates, open decision queue (DEC-*), and bounded work-package spec cards; stakeholder rollups go to ../reports/ and settled durable choices go to ../decisions/.",
    tags: ["timeline", "planning", "schedule", "raid"],
    templates: {
      "_template.md": `# Universal Parallel Project Plan & Work-Package Template

> Grounded in PMI WBS (100% rule + 8/80 granularity), MADR 4.0.0 trade-offs, experimental pre-registration (mark statistical clauses \`N/A\` for pure engineering), CPM + Stage-Gate + RAID, and executable \`Consumes -> Produces\` verification contracts.

## Three Hard Rules

1. **Two aligned views, one template**:
   - **Small projects**: keep View A + View B cards in one file.
   - **Medium / large projects**: copy **View A** to \`SCHEDULE.md\` and copy **View B** per control account to \`<ID>_<slug>.md\` (matching by \`WP ID\`).
2. **Zero formalism columns**: omit owner / approver / reviewer ceremony columns; keep only resource pools, dependency topology, calibrated estimates, and objective acceptance checks.
3. **Never invent timelines or costs (three mandatory evidence tags)**:
   - **\`[Measured]\`**: extrapolated from measured data or a completed pilot; include sample size \`n\` and formula.
   - **\`[Pending-Pilot]\`**: batch work with no baseline yet — **never guess a finish date or budget**; precede it with a minimal calibration pilot (\`X.0\`) and backfill real unit cost before unlocking the main batch.
   - **\`[Rough]\`**: only for non-pilotable engineering, writing, or external waits; always give a range (e.g., \`[Rough] 0.5-1.5d\`).

**Statuses**: \`Decision-Pending\` · \`Pending-Pilot\` · \`Ready\` · \`In-Progress\` · \`Blocked\` · \`Accepted\` · \`Descoped\`

---

# View A · Project Parallel Schedule & RAID (\`SCHEDULE.md\`)

\`\`\`yaml
---
okf_version: "0.2"
type: "Schedule"
title: "<Project Name> — Parallel Schedule"
description: "Active parallel swimlanes, stage gates, open decisions (DEC-*), and leaf work-package status for <project>."
tags: ["timeline", "schedule"]
status: "active"
sources:
  - path: "<single-source-of-truth-path>"
---
\`\`\`

## A.1 Project Coordinates

| Field | Value |
| :--- | :--- |
| **Project** | \`<Project name & version>\` |
| **Goal (1 sentence)** | \`<Objective deliverable & hard deadline>\` |
| **Baseline Date** | \`<YYYY-MM-DD>\` |
| **Hard Ceilings** | \`Deadline: <YYYY-MM-DD> · Budget: <cap> · Scarce Resources: <compute / human / API>\` |
| **Source of Truth / Deviations** | \`Data: <path> · Deviations log: <path>\` |

## A.2 Open Decisions Queue (\`DEC-*\`)

> Surface every unresolved choice blocking downstream work here. Once settled, record the outcome in the owning task card (or \`../decisions/\`) and mark \`Settled\`.

| Decision ID | Blocks | Question & Options (A / B / C) | Cutoff | Status |
| :-: | :-: | :--- | :---: | :-: |
| \`DEC-T1-01\` | \`T1.0\` | \`<A. ... / B. ... / C. ...>\` | \`<YYYY-MM-DD>\` | \`Decision-Pending\` |

## A.3 Resource-Decoupled Swimlanes

> Split lanes by **physical scarce resources**. Different lanes run in parallel by default so an idle external resource never stalls local work.

| Lane | Scarce Resource | Work Scope | Parallelism |
| :-: | :--- | :--- | :--- |
| **\`L1\`** | \`<GPU cluster / paid API>\` | \`T1.*, ...\` | \`Parallel with L2/L3\` |
| **\`L2\`** | \`<Local dev / zero-cash scripts>\` | \`T2.*, ...\` | \`Unblocked, start immediately\` |
| **\`L3\`** | \`<Human review / annotation>\` | \`T3.*\` | \`Parallel with L1/L2\` |
| **\`L4\`** | \`<Writing / figures / release>\` | \`T4.*\` | \`Rolling as upstream lands\` |

## A.4 Stage Gates & Descoping Policy

| Gate | Hard Date | Exit Criteria (all must be \`Accepted\`) | Descoping Order (what to cut first / preserve) |
| :-: | :---: | :--- | :--- |
| **G1** | \`<YYYY-MM-DD>\` | \`T1.0, T2.1\` | \`<Cut optional extensions first; protect minimal core proof>\` |
| **G2** | \`<YYYY-MM-DD>\` | \`T1.1, T3.1\` | \`<Preserve primary arm; drop secondary comparisons>\` |

## A.5 Leaf Work-Package Matrix (Critical Path \`★\`)

| WP ID | CP | Lane | Work Package | Card | Status | Depends On | Parallel | Time / Cost (Tagged) | Executable Acceptance Check |
| :-: | :-: | :-: | :--- | :-: | :-: | :--- | :--- | :--- | :--- |
| \`T1.0\` | ★ | L1 | \`<Minimal pilot>\` | [\`T1\`](T1_slug.md) | \`Decision-Pending\` | \`DEC-T1-01\` | \`L2, L3\` | \`[Rough] 1-2h · <pilot cost>\` | \`<Unit cost, throughput, and invariants verified>\` |
| \`T1.1\` | ★ | L1 | \`<Main batch>\` | [\`T1\`](T1_slug.md) | \`Pending-Pilot\` | \`T1.0\` | \`L2, L3\` | \`[Pending-Pilot] T1.0 unit cost × N\` | \`<Coverage, integrity, and checksums pass>\` |
| \`T2.1\` |  | L2 | \`<Local build & test>\` | [\`T2\`](T2_slug.md) | \`Ready\` | None | \`L1, L3\` | \`[Rough] 1-2d · 0 cash\` | \`<Automated test suite green and reproducible>\` |

## A.6 Dependency Topology (Mermaid)

\`\`\`mermaid
flowchart LR
  subgraph L1["L1 · Scarce Resource 1"]
    DEC1(("DEC-T1-01")) --> T1_0["T1.0 Pilot"] --> T1_1["T1.1 Main Batch"]
  end
  subgraph L2["L2 · Local Parallel"]
    T2_1["T2.1 Local Build"]
  end
  T1_1 --> G2(("G2 Gate"))
  T2_1 --> G2
\`\`\`

---

# View B · Single-Task Decision & Work-Package Card (\`<ID>_<slug>.md\`)

\`\`\`yaml
---
okf_version: "0.2"
type: "WorkCard"
title: "[<ID>] <Task Name>"
description: "<One line: what this work card delivers, its lane, and when to open it>"
tags: ["timeline", "<lane>"]
status: "active"
sources:
  - path: "<code / prereg / data anchor>"
---
\`\`\`

## 0. Coordinates

| Field | Value |
| :--- | :--- |
| **Control Account ID** | \`<T1>\` |
| **Swimlane** | \`<L1>\` |
| **Verification Mode** | \`<Confirmatory / Pre-specified Re-analysis / Engineering>\` |
| **Status** | \`<Decision-Pending / Pending-Pilot / Ready / In-Progress / Blocked / Accepted / Descoped>\` |
| **Depends On / Parallel / Blocks** | \`Depends: <WP/DEC> · Parallel: <L2> · Blocks: <G2>\` |
| **Anchor** | \`<repo path, commit/tag, or prereg URL>\` |
| **Resource Ledger (Tagged)** | \`<[Measured / Pending-Pilot / Rough] compute · cash · time + formula>\` |

## 1. Purpose & Scope Boundary

- **Core Question / Pain**: \`<1-2 sentences: what breaks or stays unproven without this?>\`
- **In-Scope**: \`<Concrete deliverables and claims owned here>\`
- **Out-of-Scope**: \`<Explicit exclusions to prevent scope creep>\`

## 2. Drivers, Rationale & Stopping Rules

- **Decision Drivers**: \`<Hard ceilings on budget, quality/power, and deadline>\`
- **Theory / Sizing / Capacity Basis**: \`<Sample size, power, variance, or capacity calculation; N/A if trivial>\`
- **Stopping & Exclusion Rules**:
  - **Stop / Circuit Breaker**: \`<Normal completion and budget/time/quality cutoff>\`
  - **Failure Classification**: \`<Infrastructure retries (capped) vs real failures preserved as 0 / evidence>\`

## 3. Chosen Design & Open Decisions

- **Locked Choices**: \`<Fixed versions, parameters, seeds, sampling frame, interfaces>\`
- **Primary Evaluation Criteria**: \`<Primary metric / test rule; separate from exploratory checks>\`
- **Open Decisions (mirrored in \`SCHEDULE.md\` A.2)**:
  - \`[ ] DEC-<ID>-01\` (blocks \`<WP>\`): \`<Options + cutoff>\`

## 4. Trade-Offs (≥3 Considered Options)

| Option | Time / Cost (Tagged) | Quantified Upside | Downside / Risk | Verdict |
| :--- | :--- | :--- | :--- | :---: |
| \`<Option A>\` | \`<[Tagged]>\` | \`<Metric>\` | \`<Risk>\` | \`Rejected\` |
| **\`<Option B>\`** | **\`<[Tagged]>\`** | **\`<Metric>\`** | **\`<Honest boundary>\`** | **\`Chosen\`** |
| \`<Option C>\` | \`<[Tagged]>\` | \`<Metric>\` | \`<Risk>\` | \`Fallback\` |

## 5. Leaf Work Packages (100% Rule + Pilot-First)

| WP ID | Name | Status | Depends On | Parallel | Time / Cost (Tagged) | \`Consumes -> Produces\` | Executable Verification Command & Expected Output |
| :-: | :--- | :-: | :--- | :--- | :--- | :--- | :--- |
| \`<X.0>\` | \`<Pilot>\` | \`Ready\` | \`None\` | \`L2\` | \`[Rough] <tiny cost>\` | \`<in> -> <out>\` | \`<cmd>\` -> \`<expected>\` |
| \`<X.1>\` | \`<Main>\` | \`Pending-Pilot\` | \`<X.0>\` | \`L2\` | \`[Pending-Pilot] X.0 × N\` | \`<in> -> <out>\` | \`<cmd>\` -> \`<expected>\` |

## 6. Hard Acceptance (Definition of Done)

- [ ] Every verification command in §5 passes reproducibly with zero hand-copied numbers.
- [ ] Successes, failures, timeouts, and exclusions are preserved against the locked denominator.
- [ ] Key scripts, results, or judgments have been independently checked.
- [ ] Any deviation from locked parameters is logged with reason and timestamp.

## 7. Risk & Degradation Log

| Risk ID | Quantified Trigger | Immediate Stop Action | Lossless Degradation Plan |
| :-: | :--- | :--- | :--- |
| \`RISK-<ID>-01\` | \`<e.g., pilot unit cost >2× or budget hits 80%>\` | \`<Pause batch dispatch and inspect root cause>\` | \`<Activate unbiased prefix cutoff or drop optional arm>\` |
`,
    },
  },
  {
    id: "reports",
    title: "Reports & Milestone Briefs",
    summary: "Human-facing progress reports, milestone summaries, and review responses",
    description:
      "Human-facing milestone reports, stakeholder progress briefs, and deliverable summaries citing workspace ground truth via sources; live parallel schedules go to ../timeline/ and raw logs stay in workspace artifacts.",
    tags: ["reports", "milestones", "communication"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Report"
title: "<Milestone / Period> Report — <YYYY-MM-DD>"
description: "<One line: period or milestone covered, headline outcome, and any decisions requested>"
tags: ["report"]
status: "active"
sources:
  - path: "<workspace artifact, test log, or data file>"
---

# <Milestone / Period> Report (<YYYY-MM-DD>)

## TL;DR

- **Headline**: <1-2 sentences: current status vs goal and deadline.>
- **Decisions Needed Now**: <List blocking \`DEC-*\` IDs, or "None".>

## Completed & Verified

| Item / WP | Outcome | Verification Evidence (Command / Artifact) |
| :--- | :--- | :--- |
| \`<WP or deliverable>\` | \`<Concrete result>\` | \`<command / artifact path>\` |

## Key Findings & Metrics

- <Distilled quantitative takeaways; link raw tables/scripts in \`sources\` instead of pasting raw dumps.>

## Open Decisions & Blockers

- **\`DEC-...\`** (cutoff \`<YYYY-MM-DD>\`): <Options and recommended choice + strongest counter-case.>

## Risks & Next Horizon

- **Top Risk**: <Quantified trigger + planned mitigation.>
- **Next**: <Top 2-3 immediate actions and target checkpoint.>
`,
    },
  },
  {
    id: "decisions",
    title: "Decision Records",
    summary: "MADR 4.0.0 minimal decision records capturing durable why and confirmation checks",
    description:
      "Durable why behind choices — chosen option, rejected alternatives, constraints, and confirmation check (one question per file: <context>--<question>--<YYYY-MM-DD>.md); active behavior contracts go to ../specs/ and debugging pitfalls go to ../knowhow/.",
    tags: ["decisions", "adr", "madr"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Decision"
title: "<Question>: <Chosen Option>"
description: "<One line: under which constraint we chose what, so future sessions do not re-litigate it>"
tags: ["<context>"]
status: "active"
# supersedes: ["<older-decision-slug>"]   # optional: auto-archives the superseded record to .inactive/
# pinned: true                            # optional: requires >=2 sources, verified, or generated.by: user
sources:
  - path: "<code, test, benchmark, or discussion source>"
---

# <Question>: <Chosen Option>

> Naming convention: \`<context>--<question>--<YYYY-MM-DD>.md\` (one question per record; do not number records).

## Context and Problem Statement

<What problem or constraint forced a choice? One sentence is enough for a small decision.>

## Considered Options

- <Option A>
- <Option B>

## Decision Outcome

Chosen option: "<Option>", because <concrete reason and accepted trade-off>.

### Consequences (optional)

- Good, because <benefit>.
- Bad, because <cost or boundary>.

## Confirmation

<The test, check, command, or review that proves this decision still holds; write "none — relies on review" when no mechanical check exists.>
`,
    },
  },
  {
    id: "specs",
    title: "Behavior & Interface Specs",
    summary: "Observable behavior contracts, requirements (SHALL/MUST), and acceptance scenarios",
    description:
      "Externally observable behavior contracts, CLI/API specifications, and acceptance scenarios that MUST hold; internal module boundaries go to ../architecture/ and design trade-offs go to ../decisions/.",
    tags: ["specs", "contracts"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Spec"
title: "<Capability / Contract Name>"
description: "<One line: which observable behavior or interface this contract governs and when to check it>"
tags: ["spec"]
status: "active"
sources:
  - path: "<authoritative test or implementation path>"
---

# <Capability / Contract Name>

## Purpose & Scope

- **Governs**: <Externally observable behavior or interface boundary.>
- **Non-Goals**: <What this contract explicitly does not guarantee.>

## Requirements

- **REQ-1**: The system SHALL <observable requirement>.
- **REQ-2**: When <invalid/edge condition>, the system MUST <observable failure or recovery behavior>.

## Acceptance Scenarios

- **WHEN** <precondition and action> **THEN** <observable state or output>.
- **WHEN** <edge / failure / idempotency input> **THEN** <observable guard or error>.

## Verification

- Command: \`<executable verification command>\`
- Expected: <Objective pass condition.>
`,
    },
  },
  {
    id: "architecture",
    title: "Architecture & Ownership",
    summary: "Module boundaries, state owners, data flows, and non-negotiable invariants",
    description:
      "Durable component boundaries, single state owners, cross-module interfaces, and system invariants; why an option was chosen goes to ../decisions/ and recurring operational traps go to ../knowhow/.",
    tags: ["architecture", "boundaries"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Architecture"
title: "<Subsystem / Boundary Name>"
description: "<One line: which modules or state boundary this explains and when to consult it>"
tags: ["architecture"]
status: "active"
sources:
  - path: "<entry file path#L1-L50>"
---

# <Subsystem / Boundary Name>

## Responsibility & Boundary

<What this subsystem owns in plain language, and what it explicitly does NOT own.>

## State & Interface Ownership

| State / Surface | Single Owner | Public Interface / File Anchor |
| :--- | :--- | :--- |
| \`<state or contract>\` | \`<module>\` | \`<path>\` |

## Invariants

- <Non-negotiable rule that breaks callers or data integrity if violated.>

## Known Limits & Non-Goals

- <Explicit assumptions, scaling limits, or deferred capabilities.>
`,
    },
  },
  {
    id: "knowhow",
    title: "Knowhow & Pitfalls",
    summary: "Verified root-cause patterns, negative knowledge, and repeatable verification recipes",
    description:
      "Verified root-cause patterns, dead ends that failed, environment traps, and repeatable verification recipes (negative knowledge); module ownership goes to ../architecture/ and formal contracts go to ../specs/.",
    tags: ["knowhow", "pitfalls", "recipes"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Knowhow"
title: "<Symptom or Surface>: <Root Cause / Recipe>"
description: "<One line: when a future session should read this pitfall or verification recipe>"
tags: ["knowhow"]
status: "active"
sources:
  - path: "<repro test, commit, or failure log>"
---

# <Symptom or Surface>: <Root Cause / Recipe>

<!-- Optional: on a second recurrence, add one line here:
Enforcement candidate: <what automated test/lint/error should reject this and where it runs>
-->

## Conclusion / Recipe

<State the actionable takeaway first. What to do, and what concrete check confirms it.>

## Root Cause & Evidence

- <Observed failure, reproduction, and verified cause — separate fact from hypothesis.>

## Applicability Boundary & Counterexamples

- <When this rule applies and when it does NOT apply. Avoid blanket bans.>
`,
    },
  },
  {
    id: "experiments",
    title: "Experiments & Benchmarks",
    summary: "Controlled comparisons, pilot calibrations, stopping rules, and empirical results",
    description:
      "Controlled experiments, pilot calibrations, preregistered hypotheses, stopping/exclusion rules, and measured results including negative findings; stakeholder rollups go to ../reports/ and settled rules go to ../decisions/.",
    tags: ["experiments", "benchmarks", "evidence"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Experiment"
title: "<Experiment Name> (<YYYY-MM-DD>)"
description: "<One line: hypothesis tested, main metric, and keep/reject/narrow disposition>"
tags: ["experiment"]
status: "active"
sources:
  - path: "<script, dataset manifest, or result file>"
---

# <Experiment Name>

## Hypothesis & Falsification Condition

- **Question**: <Concrete question this comparison answers.>
- **Falsifiable Hypothesis**: <What outcome confirms vs falsifies the hypothesis.>

## Fixed Setup (Locked Before Run)

- **Baseline / Control vs Treatment**: <Exact commit/revision, model/config, shared inputs.>
- **Primary Metric & Evaluator**: <Substantive behavioral metric, not formatting proxy.>
- **Pilot Calibration & Budget**: \`<[Measured / Pending-Pilot / Rough]>\` unit cost, trial count, and stop cutoff.
- **Exclusion Rules**: <Infrastructure retries (capped) vs genuine failures preserved in denominator.>

## Measured Results

| Arm | Primary Metric | Discordant Wins / Losses | Total Cost / Latency | Cost per Success |
| :--- | :---: | :---: | :---: | :---: |
| Control | \`<val>\` | — | \`<val>\` | \`<val>\` |
| Treatment | \`<val>\` | \`+X / -Y\` | \`<val>\` | \`<val>\` |

- **Failures & Counterexamples**: <Record failed, timed-out, or inconclusive trials honestly.>

## Disposition

- **Verdict**: \`keep | reject | narrow | repeat | stop\`
- **Applicability Boundary**: <Where the result generalizes and where it does not.>
`,
    },
  },
  {
    id: "tasks",
    title: "Active Tasks & Handoffs",
    summary: "Bounded working briefs and verification handoffs (archived to .inactive/ when done)",
    description:
      "Active bounded work briefs and verification handoffs; multi-workstream schedules go to ../timeline/, and once a task finishes, distill durable lessons into domain folders and set status: archived so OmniWiki moves it to .inactive/.",
    tags: ["tasks", "handoff"],
    templates: {
      "_template.md": `---
okf_version: "0.2"
type: "Task"
title: "<Short Task Title>"
description: "<One line: bounded goal, active status, and key entry point>"
tags: ["task"]
status: "active"
sources:
  - path: "<relevant code or spec path>"
---

# <Short Task Title>

## Objective & Done Condition

- **Goal**: <Concrete observable outcome.>
- **Out-of-Scope**: <What NOT to touch in this task.>
- **Context Links**: [[<related-decision-or-spec>]]

## Verification Plan

- Command: \`<real verification command>\`
- Expected: <Objective output proving the goal holds.>

## Handoff

- **Changed Files**: <paths>
- **Commands Run & Results**: <exact commands and observed outputs>
- **Local Decisions**: \`Decision: <choice> — <rationale> — <consequence if wrong>\`
- **Distill Candidates**: <Any durable decision/pitfall to promote to \`../decisions/\` or \`../knowhow/\` before setting \`status: archived\`.>
`,
    },
  },
];

export const WIKI_PRESETS: readonly WikiPresetSpec[] = [
  {
    id: "minimal",
    label: "Minimal (Flat Root)",
    summary: "Start flat at wiki/ root with zero preset folders; grow organically or add modules later.",
    modules: [],
  },
  {
    id: "engineering",
    label: "Engineering",
    summary: "Software projects: specs, decisions (MADR), architecture, knowhow, and bounded tasks.",
    modules: ["specs", "decisions", "architecture", "knowhow", "tasks"],
  },
  {
    id: "research",
    label: "Research & Big Project Sprint",
    summary: "Long-horizon research and delivery: parallel timeline (SCHEDULE.md + work cards), reports, experiments, decisions, and knowhow.",
    modules: ["timeline", "reports", "experiments", "decisions", "knowhow"],
  },
  {
    id: "full",
    label: "Full Suite",
    summary: "All 8 modules: timeline, reports, specs, decisions, architecture, knowhow, experiments, and tasks.",
    modules: ["timeline", "reports", "specs", "decisions", "architecture", "knowhow", "experiments", "tasks"],
  },
];

export function getModuleSpec(id: string): WikiModuleSpec | undefined {
  return WIKI_MODULES.find((item) => item.id === id);
}

export function getPresetSpec(id: string): WikiPresetSpec | undefined {
  return WIKI_PRESETS.find((item) => item.id === id);
}
