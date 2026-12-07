---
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

> Naming convention: `<context>--<question>--<YYYY-MM-DD>.md` (one question per record; do not number records).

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
