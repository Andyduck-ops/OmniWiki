---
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

- Command: `<executable verification command>`
- Expected: <Objective pass condition.>
