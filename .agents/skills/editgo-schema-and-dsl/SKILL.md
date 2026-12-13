---
name: editgo-schema-and-dsl
description: >-
  Use when modifying the EditGo Canonical Timeline JSON Schema, adding clip/track/asset
  fields, implementing TypeScript Zod validators, or adding AI Copilot DSL commands.
---

# EditGo Timeline Schema & AI DSL Workflow

Use this skill whenever editing `engine/serialization`, `engine/dsl`, or `packages/schema`.

## 1. Dual-Language Parity Rule
- `engine/serialization` (C++20 AST) is the authoritative evaluator, and `packages/schema` (TypeScript + Zod) must mirror it 1:1.
- Never add a field to TypeScript without updating C++ serialization/validation (and vice versa).

## 2. Schema Invariants
- **Time Units:** Every timestamp/duration field ends in `Us` (`startUs`, `durationUs`, `sourceInUs`, `sourceOutUs`, `timeUs`) and uses integer microseconds (`int64_t` in C++, safe integer in TS).
- **Versioning & Sync:** Keep `schemaVersion` (SemVer) and monotonic `revision` integer intact for offline sync conflict detection (`Keep Both / Choose Version`).
- **Asset Integrity:** Preserve `sha256` + duration/codec fingerprint fields on `assets[id]` so `720p` proxies can relink to original `4K` files losslessly.
- **Security Sanitization:** Any `.editgo` archive or shared preset loader in `engine/serialization` must reject path-traversal URIs (`../`, absolute OS paths) and clamp out-of-range numeric parameters.
- **Pending Schema Additions (track in `STATUS.md`):**
  - Clip speed/time-remapping: `speed`, `speedCurve`, `preservePitch`, `reverse`.
  - Asset probe metadata: `sar`, `colorRange` (`limited`/`full`), `colorMatrix` (`bt601`/`bt709`/`bt2020`), `hasAlpha` / `alphaMode`.
  - Typed definitions for `compoundDefs`, `presetsApplied`, `reviewMarkers`, `isPlaceholder`, and transition handle/overlap semantics.

## 3. AI Copilot Safe Command DSL (`engine/dsl`)
- LLMs **never** emit raw Timeline JSON patches. Every AI edit maps to a typed command in `commands[]` (`op` + validated arguments).
- Every `commands[]` batch must:
  1. Validate target IDs, bounds, and parameter ranges before mutating state.
  2. Produce a human-readable `summary` for the diff preview UI.
  3. Execute inside **one atomic Undo/Redo transaction** (`transactionId`) so the user can revert the entire AI batch in one tap.

## 4. Verification
- Add/update GoogleTest round-trip serialization, invalid-URI rejection, and DSL rollback tests in `engine/tests/`.
- Add/update Zod schema validation tests in `packages/schema/`.
