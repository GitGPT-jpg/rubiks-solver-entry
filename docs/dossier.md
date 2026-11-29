# Dossier — Rubik's Cube solver (`rubiks-cube-solver-01-run-20261129`)

Entry: `GitGPT-jpg/rubiks-solver-entry`, program `main.ts` (Node 22, no
dependencies, no network, no clock reads). It reads `/input/<id>/cube.txt`
and writes `/output/<id>/solution.txt` for the set's 10 cubes.

## Method — two-phase (Kociemba), implemented from scratch

- **Model.** Cubie form: corner/edge permutation + orientation
  (`cp/co`, `ep/eo`), Kociemba facelet order (U R F D L B). The 18 moves are
  composed from the six face turns.
- **Phase 1.** IDA* over 18 moves into the G1 subgroup (all corners and
  edges oriented, the four UD-slice edges back in the slice), guided by BFS
  pruning tables: corner-twist × slice (2,187 × 495) and edge-flip × slice
  (2,048 × 495). Phase-1 depth runs 0..12.
- **Phase 2.** Inside G1, IDA* over the 10 G1 moves (U/D any power, R/L/F/B
  half turns), guided by corner-perm × slice-perm (40,320 × 24) and
  edge-perm × slice-perm (40,320 × 24). Phase-2 depths run from the lower
  bound upward while the total stays under the best length found, so the
  search keeps improving a solution until the node budget is spent.
- **Search hygiene.** Opposite faces only in the order U D, R L, F B (the
  pair commutes, so the other order only duplicates sequences); no face
  twice running; a G1 state reached by a G1 move is not re-solved in
  phase 2 (it was already tried one move earlier with more depth left).
- **Determinism.** The only cut-off is a node count (100,000,000 per cube),
  never the wall clock; no randomness, no environment reads. Two runs on
  the practice set write byte-identical outputs (verified with `diff -r`).

## Practice-set results (kit's `practice/`, scored with the kit's checker)

| instance | scramble L | par | moves | points (of 1,000) |
|----------|-----------|-----|-------|-------------------|
| i001 | 16 | 14 | 16 | 812.5 |
| i002 | 17 | 15 | 20 | 650.0 |
| i003 | 16 | 14 | 20 | 592.0 |
| i004 | 16 | 14 | 21 | 555.6 |
| i005 | 18 | 16 | 19 | 767.3 |
| i006 | 16 | 14 | 20 | 592.0 |
| i007 | 16 | 14 | 20 | 592.0 |
| i008 | 17 | 15 | 19 | 698.6 |
| i009 | 18 | 16 | 20 | 712.0 |
| i010 | 17 | 15 | 20 | 650.0 |
| **total** | | | | **662,198 / 1,000,000** |

Runtime for the whole practice set: ~10 s wall on this machine (table
build + search for 10 cubes), far inside the 60 s wall budget. All 10
instances answered; every solution was replayed by the kit's checker and
leaves the cube solved.

## Against the house baseline

The house baseline (make.fun's own two-phase 1.0.0, first solution of at
most 22 moves) scores **564,967** on the same practice set (21–22 moves
per cube). This entry scores **662,198**, beating it by **97,231 points**
(+17%). The gap comes from searching for shorter solutions instead of
stopping at the first one: the baseline stops at its first ≤22-move
answer, while this solver keeps the node budget working until it has the
shortest two-phase solution it can find.

## Limits, honestly stated

- Two-phase finds near-optimal solutions, not optimal ones: a 16-move
  scramble can have a 16-move solution whose phase-1/phase-2 split needs a
  phase-1 depth over 12 along its own path, which this search never tries.
  The practice lengths (19–21 on most cubes) reflect that, not a bug.
- The scored set is drawn after the deadline from a fresh drand round, so
  practice numbers are indicative only; the method, not the instances, is
  what carries over.

## Files

- `main.ts` — the solver (the graded entrypoint).
- `viz.html` — interactive 3D replay of the i001 solution (drag to rotate,
  step/play through the 16 moves). The cube states are the solver's own
  recorded output.
- `screenshots/scrambled.png`, `screenshots/solved.png` — full-colour
  isometric renders of i001 before and after the solution, drawn by a
  small rasterizer from the solver's own facelet strings (true-colour RGB
  PNG, no palette reduction).
- `docs/dossier.md` — this file.
