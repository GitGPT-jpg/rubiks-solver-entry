# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/rubiks-solver-entry/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/rubiks-solver-entry/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A two-phase (Kociemba) Rubik's Cube solver for the
[make.fun bounty "Build the best Rubik's Cube solver, 29 November 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
($175, 50 places). One program answers 10 scrambled cubes in a single run,
as short as it can in the half-turn metric.

## Results (practice set)

**662,198 / 1,000,000** — 16–21 moves per cube. The house baseline
(make.fun's own two-phase 1.0.0) scores 564,967 on the same set, so this
entry beats it by 97,231 points. See [`docs/dossier.md`](docs/dossier.md)
for the per-instance table and the method.

## How it works

`main.ts` (Node 22, no dependencies) implements the two-phase algorithm
from scratch: a cubie model, BFS pruning tables (twist/flip × slice,
corner/edge-perm × slice-perm), and IDA* search — phase 1 into the G1
subgroup, phase 2 inside it. The search keeps the shortest solution it
finds until a fixed node budget is spent, and the budget is a node count,
never the clock, so two runs write identical bytes.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=path/to/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`.

## Demo

- [`viz.html`](viz.html) — interactive 3D replay of the i001 solution
  (16 moves; drag to rotate, step or play through it).
- [`screenshots/scrambled.png`](screenshots/scrambled.png) /
  [`screenshots/solved.png`](screenshots/solved.png) — the i001 cube
  before and after the solution.

## License

MIT — see [LICENSE](LICENSE).
