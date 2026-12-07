# Universal Parallel Project Plan & Work-Package Template

> Grounded in PMI WBS (100% rule + 8/80 granularity), MADR 4.0.0 trade-offs, experimental pre-registration (mark statistical clauses `N/A` for pure engineering), CPM + Stage-Gate + RAID, and executable `Consumes -> Produces` verification contracts.

## Three Hard Rules

1. **Two aligned views, one template**:
   - **Small projects**: keep View A + View B cards in one file.
   - **Medium / large projects**: copy **View A** to `SCHEDULE.md` and copy **View B** per control account to `<ID>_<slug>.md` (matching by `WP ID`).
2. **Zero formalism columns**: omit owner / approver / reviewer ceremony columns; keep only resource pools, dependency topology, calibrated estimates, and objective acceptance checks.
3. **Never invent timelines or costs (three mandatory evidence tags)**:
   - **`[Measured]`**: extrapolated from measured data or a completed pilot; include sample size `n` and formula.
   - **`[Pending-Pilot]`**: batch work with no baseline yet — **never guess a finish date or budget**; precede it with a minimal calibration pilot (`X.0`) and backfill real unit cost before unlocking the main batch.
   - **`[Rough]`**: only for non-pilotable engineering, writing, or external waits; always give a range (e.g., `[Rough] 0.5-1.5d`).

**Statuses**: `Decision-Pending` · `Pending-Pilot` · `Ready` · `In-Progress` · `Blocked` · `Accepted` · `Descoped`

---

# View A · Project Parallel Schedule & RAID (`SCHEDULE.md`)

```yaml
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
```

## A.1 Project Coordinates

| Field | Value |
| :--- | :--- |
| **Project** | `<Project name & version>` |
| **Goal (1 sentence)** | `<Objective deliverable & hard deadline>` |
| **Baseline Date** | `<YYYY-MM-DD>` |
| **Hard Ceilings** | `Deadline: <YYYY-MM-DD> · Budget: <cap> · Scarce Resources: <compute / human / API>` |
| **Source of Truth / Deviations** | `Data: <path> · Deviations log: <path>` |

## A.2 Open Decisions Queue (`DEC-*`)

> Surface every unresolved choice blocking downstream work here. Once settled, record the outcome in the owning task card (or `../decisions/`) and mark `Settled`.

| Decision ID | Blocks | Question & Options (A / B / C) | Cutoff | Status |
| :-: | :-: | :--- | :---: | :-: |
| `DEC-T1-01` | `T1.0` | `<A. ... / B. ... / C. ...>` | `<YYYY-MM-DD>` | `Decision-Pending` |

## A.3 Resource-Decoupled Swimlanes

> Split lanes by **physical scarce resources**. Different lanes run in parallel by default so an idle external resource never stalls local work.

| Lane | Scarce Resource | Work Scope | Parallelism |
| :-: | :--- | :--- | :--- |
| **`L1`** | `<GPU cluster / paid API>` | `T1.*, ...` | `Parallel with L2/L3` |
| **`L2`** | `<Local dev / zero-cash scripts>` | `T2.*, ...` | `Unblocked, start immediately` |
| **`L3`** | `<Human review / annotation>` | `T3.*` | `Parallel with L1/L2` |
| **`L4`** | `<Writing / figures / release>` | `T4.*` | `Rolling as upstream lands` |

## A.4 Stage Gates & Descoping Policy

| Gate | Hard Date | Exit Criteria (all must be `Accepted`) | Descoping Order (what to cut first / preserve) |
| :-: | :---: | :--- | :--- |
| **G1** | `<YYYY-MM-DD>` | `T1.0, T2.1` | `<Cut optional extensions first; protect minimal core proof>` |
| **G2** | `<YYYY-MM-DD>` | `T1.1, T3.1` | `<Preserve primary arm; drop secondary comparisons>` |

## A.5 Leaf Work-Package Matrix (Critical Path `★`)

| WP ID | CP | Lane | Work Package | Card | Status | Depends On | Parallel | Time / Cost (Tagged) | Executable Acceptance Check |
| :-: | :-: | :-: | :--- | :-: | :-: | :--- | :--- | :--- | :--- |
| `T1.0` | ★ | L1 | `<Minimal pilot>` | [`T1`](T1_slug.md) | `Decision-Pending` | `DEC-T1-01` | `L2, L3` | `[Rough] 1-2h · <pilot cost>` | `<Unit cost, throughput, and invariants verified>` |
| `T1.1` | ★ | L1 | `<Main batch>` | [`T1`](T1_slug.md) | `Pending-Pilot` | `T1.0` | `L2, L3` | `[Pending-Pilot] T1.0 unit cost × N` | `<Coverage, integrity, and checksums pass>` |
| `T2.1` |  | L2 | `<Local build & test>` | [`T2`](T2_slug.md) | `Ready` | None | `L1, L3` | `[Rough] 1-2d · 0 cash` | `<Automated test suite green and reproducible>` |

## A.6 Dependency Topology (Mermaid)

```mermaid
flowchart LR
  subgraph L1["L1 · Scarce Resource 1"]
    DEC1(("DEC-T1-01")) --> T1_0["T1.0 Pilot"] --> T1_1["T1.1 Main Batch"]
  end
  subgraph L2["L2 · Local Parallel"]
    T2_1["T2.1 Local Build"]
  end
  T1_1 --> G2(("G2 Gate"))
  T2_1 --> G2
```

---

# View B · Single-Task Decision & Work-Package Card (`<ID>_<slug>.md`)

```yaml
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
```

## 0. Coordinates

| Field | Value |
| :--- | :--- |
| **Control Account ID** | `<T1>` |
| **Swimlane** | `<L1>` |
| **Verification Mode** | `<Confirmatory / Pre-specified Re-analysis / Engineering>` |
| **Status** | `<Ready / Pending-Pilot / In-Progress / Blocked / Accepted>` |
| **Depends On / Parallel / Blocks** | `Depends: <WP/DEC> · Parallel: <L2> · Blocks: <G2>` |
| **Anchor** | `<repo path, commit/tag, or prereg URL>` |
| **Resource Ledger (Tagged)** | `<[Measured / Pending-Pilot / Rough] compute · cash · time + formula>` |

## 1. Purpose & Scope Boundary

- **Core Question / Pain**: `<1-2 sentences: what breaks or stays unproven without this?>`
- **In-Scope**: `<Concrete deliverables and claims owned here>`
- **Out-of-Scope**: `<Explicit exclusions to prevent scope creep>`

## 2. Drivers, Rationale & Stopping Rules

- **Decision Drivers**: `<Hard ceilings on budget, quality/power, and deadline>`
- **Theory / Sizing / Capacity Basis**: `<Sample size, power, variance, or capacity calculation; N/A if trivial>`
- **Stopping & Exclusion Rules**:
  - **Stop / Circuit Breaker**: `<Normal completion and budget/time/quality cutoff>`
  - **Failure Classification**: `<Infrastructure retries (capped) vs real failures preserved as 0 / evidence>`

## 3. Chosen Design & Open Decisions

- **Locked Choices**: `<Fixed versions, parameters, seeds, sampling frame, interfaces>`
- **Primary Evaluation Criteria**: `<Primary metric / test rule; separate from exploratory checks>`
- **Open Decisions (mirrored in `SCHEDULE.md` A.2)**:
  - `[ ] DEC-<ID>-01` (blocks `<WP>`): `<Options + cutoff>`

## 4. Trade-Offs (≥3 Considered Options)

| Option | Time / Cost (Tagged) | Quantified Upside | Downside / Risk | Verdict |
| :--- | :--- | :--- | :--- | :---: |
| `<Option A>` | `<[Tagged]>` | `<Metric>` | `<Risk>` | `Rejected` |
| **`<Option B>`** | **`<[Tagged]>`** | **`<Metric>`** | **`<Honest boundary>`** | **`Chosen`** |
| `<Option C>` | `<[Tagged]>` | `<Metric>` | `<Risk>` | `Fallback` |

## 5. Leaf Work Packages (100% Rule + Pilot-First)

| WP ID | Name | Status | Depends On | Parallel | Time / Cost (Tagged) | `Consumes -> Produces` | Executable Verification Command & Expected Output |
| :-: | :--- | :-: | :--- | :--- | :--- | :--- | :--- |
| `<X.0>` | `<Pilot>` | `Ready` | `None` | `L2` | `[Rough] <tiny cost>` | `<in> -> <out>` | `<cmd>` -> `<expected>` |
| `<X.1>` | `<Main>` | `Pending-Pilot` | `<X.0>` | `L2` | `[Pending-Pilot] X.0 × N` | `<in> -> <out>` | `<cmd>` -> `<expected>` |

## 6. Hard Acceptance (Definition of Done)

- [ ] Every verification command in §5 passes reproducibly with zero hand-copied numbers.
- [ ] Successes, failures, timeouts, and exclusions are preserved against the locked denominator.
- [ ] Key scripts, results, or judgments have been independently checked.
- [ ] Any deviation from locked parameters is logged with reason and timestamp.

## 7. Risk & Degradation Log

| Risk ID | Quantified Trigger | Immediate Stop Action | Lossless Degradation Plan |
| :-: | :--- | :--- | :--- |
| `RISK-<ID>-01` | `<e.g., pilot unit cost >2× or budget hits 80%>` | `<Pause batch dispatch and inspect root cause>` | `<Activate unbiased prefix cutoff or drop optional arm>` |
