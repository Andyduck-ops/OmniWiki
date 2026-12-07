---
okf_version: "0.2"
type: "Decision"
title: "Single-source TypeScript architecture without heavy workflow gates"
description: "Why OmniWiki uses pure TS + zero-token materializer + single-source multi-harness projection instead of TS+Python runtimes and QbD/multi-stage ceremony."
tags: ["architecture", "core", "context-driven"]
status: "active"
pinned: true
generated:
  by: "user"
  at: "2026-12-07"
sources:
  - path: "package.json"
  - path: "src/core/materializer.ts"
  - path: "src/adapters/generate.ts"
---

# Single-source TypeScript architecture without heavy workflow gates

## Context and Problem Statement

Heavy multi-stage workflows (17 skills, dual TS+Python runtimes, QbD 1/2 audits, operation receipt state machines) add high ceremony tailored to weak models while leaving project wikis under-scaffolded and unstable.

## Considered Options

- Keep evolving the legacy TS+Python multi-stage workflow in place.
- Build a clean TypeScript-only Context-Driven Work system (`OmniWiki`) pairing a zero-token fractal materializer with modular starter templates and single-source multi-harness projection.

## Decision Outcome

Chosen option: "Clean TypeScript-only `OmniWiki`", because frontier models perform best from a structured, compiled, source-backed `wiki/` spine rather than rigid stage choreography, and maintaining one canonical content source that projects to Claude Code, Codex, Cursor, Antigravity, and OMP eliminates multi-harness drift.

## Confirmation

`npm test` (`src/tests/omniwiki.test.ts`) verifies pure materialization, `_*.md` template handling, cold-start directory visibility, promotion gating, and byte-identical single-source adapter projection across all five harnesses.
