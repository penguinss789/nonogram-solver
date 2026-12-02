# Nonogram solver

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/penguinss789/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/penguinss789/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A deterministic nonogram solver for the make.fun competition
`nonogram-solver-01-run-20261202`.

## How it works

- **Exact line solving.** Each row/column is solved exactly with a
  forward/backward dynamic program over block placements: cells every
  consistent placement agrees on are settled, and a line with no
  consistent placement is a contradiction. Lines are re-solved to a fixed
  point, tracking only dirty lines.
- **Search.** When propagation stalls, the solver branches on the
  unsolved line with the fewest consistent placements (counted with a
  capped DP), trying each of its placements in a fixed order, recursively.
  If a line has too many placements to enumerate, it falls back to
  branching on a single unknown cell of that line (filled, then empty).
- **Determinism.** All search budgets are counted in search nodes, never
  in wall-clock time. There is no clock read and no randomness, so two
  runs on the same set write identical bytes.

## Layout

- `main.ts` — the whole solver (Node 22, `node:fs`/`node:path` only).
- `LICENSE` — MIT, the kit starter's licence.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
