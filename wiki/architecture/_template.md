---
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
| `<state or contract>` | `<module>` | `<path>` |

## Invariants

- <Non-negotiable rule that breaks callers or data integrity if violated.>

## Known Limits & Non-Goals

- <Explicit assumptions, scaling limits, or deferred capabilities.>
