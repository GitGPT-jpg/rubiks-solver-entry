// Rubik's Cube solver — a two-phase (Kociemba) solver written for the
// rubiks-cube-solver-01-run-20261129 bounty on make.fun.
//
// Method: cubie model (corner/edge permutation + orientation). Phase 1 drives
// the cube into the G1 subgroup (all corners and edges oriented, the four
// UD-slice edges back in the slice) with an IDA* search over 18 moves, guided
// by BFS pruning tables (corner-twist x slice, edge-flip x slice). Phase 2
// solves inside G1 with the 10 G1 moves, guided by (corner-perm x slice-perm)
// and (edge-perm x slice-perm) pruning tables. The whole search is cut off by
// a node count, never by the wall clock, so two runs write identical bytes.
// Phase-1 depth runs from 0 upward; at each depth, every G1 state reached is
// solved in phase 2 with depths from the lower bound upward, keeping the
// shortest solution found until the node budget is spent.
//
// Run: node main.ts, with /input/<id>/cube.txt in and /output/<id>/solution.txt
// out (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the paths, as the
// kit's starter does). Node 22, no dependencies, no network, no clock reads.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U R F D L B (index 0..5). Corners URF UFL ULB UBR DFR DLF DBL DRB.
// Edges UR UF UL UB DR DF DL DB FR FL BL BR.
const FACES = 'URFDLB';
const MOVE_NAME = [
  'U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'",
];
// A face turn as cubie permutation + orientation deltas. new[ to ] comes from
// old[ from ], orientation added mod 3 (corners) / mod 2 (edges).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// The 18 moves (face * 3 + power; power 0 quarter, 1 half, 2 counter-quarter),
// each composed from its face turn applied power + 1 times.
type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };
function identityCube(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function multiplyInto(c: Cubie, m: { cp: number[]; co: number[]; ep: number[]; eo: number[] }): void {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) { const s = m.cp[i]; cp[i] = c.cp[s]; co[i] = (c.co[s] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const s = m.ep[i]; ep[i] = c.ep[s]; eo[i] = (c.eo[s] + m.eo[i]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}
const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const c = identityCube();
    for (let k = 0; k <= p; k++) multiplyInto(c, BASIC[f]);
    MOVES.push(c);
  }
}
// Moves that stay inside G1: U/D any power, R/L/F/B half turns.
const G1_MOVE = new Array(18).fill(false);
for (const m of [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]) G1_MOVE[m] = true;
// Phase-2 move list (10 moves), as indices into the 18 moves.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

// ------------------------------------------------------------ facelet parsing
// Facelet positions in the 54-letter string (Kociemba order, faces U R F D L B).
const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function parseFacelets(s: string): Cubie | null {
  if (s.length !== 54) return null;
  const c = identityCube();
  for (let i = 0; i < 8; i++) {
    const slots = CORNER_FACELET[i];
    let found = false;
    for (let j = 0; j < 8 && !found; j++) {
      for (let o = 0; o < 3 && !found; o++) {
        let ok = true;
        for (let n = 0; n < 3; n++) if (s[slots[(n + o) % 3]] !== CORNER_COLOR[j][n]) { ok = false; break; }
        if (ok) { c.cp[i] = j; c.co[i] = o; found = true; }
      }
    }
    if (!found) return null;
  }
  for (let i = 0; i < 12; i++) {
    const slots = EDGE_FACELET[i];
    let found = false;
    for (let j = 0; j < 12 && !found; j++) {
      for (let o = 0; o < 2 && !found; o++) {
        let ok = true;
        for (let n = 0; n < 2; n++) if (s[slots[(n + o) % 2]] !== EDGE_COLOR[j][n]) { ok = false; break; }
        if (ok) { c.ep[i] = j; c.eo[i] = o; found = true; }
      }
    }
    if (!found) return null;
  }
  return c;
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function twistOf(co: number[]): number {
  let v = 0; for (let i = 0; i < 7; i++) v = v * 3 + co[i]; return v;
}
function flipOf(eo: number[]): number {
  let v = 0; for (let i = 0; i < 11; i++) v = v * 2 + eo[i]; return v;
}
// Combination index of the 4 slice edges (cubies 8..11) among the 12 slots.
const SLICE_MASK_TO_IDX = new Int16Array(4096).fill(-1);
const SLICE_IDX_TO_MASK: number[] = [];
{
  let idx = 0;
  // Enumerate downward so the solved state's mask (slice edges on slots
  // 8..11, mask 0b111100000000) is index 0, like every other coordinate.
  for (let mask = 4095; mask >= 0; mask--) {
    let bits = 0; for (let b = 0; b < 12; b++) if (mask & (1 << b)) bits++;
    if (bits === 4) { SLICE_MASK_TO_IDX[mask] = idx; SLICE_IDX_TO_MASK.push(mask); idx++; }
  }
}
function sliceOf(ep: number[]): number {
  let mask = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) mask |= 1 << i;
  return SLICE_MASK_TO_IDX[mask];
}
// Factorial index of a permutation (array of distinct values 0..n-1).
function permIndex(p: number[]): number {
  let v = 0; const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    v += smaller * FACT[n - 1 - i];
  }
  return v;
}
function permFromIndex(idx: number, n: number): number[] {
  const pool = Array.from({ length: n }, (_, i) => i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (idx / f) | 0; idx -= q * f; out[i] = pool.splice(q, 1)[0]; }
  return out;
}
function cpOf(cp: number[]): number { return permIndex(cp); }
function epUDOf(ep: number[]): number { return permIndex(ep.slice(0, 8)); }
function slicePermOf(ep: number[]): number {
  const seq: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) seq.push(ep[i] - 8);
  return permIndex(seq);
}

// ------------------------------------------------------------- tables (built once)
// Move tables: twistM[twist * 18 + m], flipM, sliceM; cpM/epM/spM over 10 moves.
let twistM: Int32Array; let flipM: Int32Array; let sliceM: Int32Array;
let cpM: Int32Array; let epM: Int32Array; let spM: Int32Array;
// Pruning tables (BFS depths, -1 = unseen): twist x slice, flip x slice,
// corner-perm x slice-perm, edge-perm x slice-perm.
let prTwSl: Int8Array; let prFlSl: Int8Array; let prCpSp: Int8Array; let prEpSp: Int8Array;

function buildMoveTables(): void {
  twistM = new Int32Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const c = identityCube();
    let v = t;
    for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; v = (v / 3) | 0; }
    let sum = 0; for (let i = 0; i < 7; i++) sum += c.co[i];
    c.co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const d = identityCube(); d.co = c.co.slice(); d.cp = c.cp.slice();
      multiplyInto(d, MOVES[m]);
      twistM[t * 18 + m] = twistOf(d.co);
    }
  }
  flipM = new Int32Array(2048 * 18);
  for (let t = 0; t < 2048; t++) {
    const c = identityCube();
    let v = t;
    for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; v = (v / 2) | 0; }
    let sum = 0; for (let i = 0; i < 11; i++) sum += c.eo[i];
    c.eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      const d = identityCube(); d.eo = c.eo.slice(); d.ep = c.ep.slice();
      multiplyInto(d, MOVES[m]);
      flipM[t * 18 + m] = flipOf(d.eo);
    }
  }
  sliceM = new Int32Array(495 * 18);
  for (let t = 0; t < 495; t++) {
    const mask = SLICE_IDX_TO_MASK[t];
    const c = identityCube();
    let ud = 0; let sl = 8;
    for (let i = 0; i < 12; i++) c.ep[i] = (mask & (1 << i)) ? sl++ : ud++;
    for (let m = 0; m < 18; m++) {
      const d = identityCube(); d.ep = c.ep.slice();
      multiplyInto(d, MOVES[m]);
      sliceM[t * 18 + m] = sliceOf(d.ep);
    }
  }
  cpM = new Int32Array(40320 * 10);
  for (let t = 0; t < 40320; t++) {
    const c = identityCube(); c.cp = permFromIndex(t, 8);
    for (let k = 0; k < 10; k++) {
      const d = identityCube(); d.cp = c.cp.slice();
      multiplyInto(d, MOVES[P2_MOVES[k]]);
      cpM[t * 10 + k] = cpOf(d.cp);
    }
  }
  epM = new Int32Array(40320 * 10);
  for (let t = 0; t < 40320; t++) {
    const c = identityCube(); c.ep = permFromIndex(t, 8).concat([8, 9, 10, 11]);
    for (let k = 0; k < 10; k++) {
      const d = identityCube(); d.ep = c.ep.slice();
      multiplyInto(d, MOVES[P2_MOVES[k]]);
      epM[t * 10 + k] = epUDOf(d.ep);
    }
  }
  spM = new Int32Array(24 * 10);
  for (let t = 0; t < 24; t++) {
    const order = permFromIndex(t, 4);
    const c = identityCube();
    for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + order[i];
    for (let k = 0; k < 10; k++) {
      const d = identityCube(); d.ep = c.ep.slice();
      multiplyInto(d, MOVES[P2_MOVES[k]]);
      spM[t * 10 + k] = slicePermOf(d.ep);
    }
  }
}

function bfsPrune(sizeA: number, sizeB: number, moveA: Int32Array, moveB: Int32Array,
    nMoves: number, stride: number): Int8Array {
  const table = new Int8Array(sizeA * sizeB).fill(-1);
  const queue = new Int32Array(sizeA * sizeB);
  let head = 0; let tail = 0;
  table[0] = 0; queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const a = (cur / sizeB) | 0; const b = cur % sizeB;
    const depth = table[cur];
    for (let m = 0; m < nMoves; m++) {
      const na = moveA[a * stride + m]; const nb = moveB[b * stride + m];
      const nxt = na * sizeB + nb;
      if (table[nxt] < 0) { table[nxt] = depth + 1; queue[tail++] = nxt; }
    }
  }
  return table;
}

function buildPruneTables(): void {
  prTwSl = bfsPrune(2187, 495, twistM, sliceM, 18, 18);
  prFlSl = bfsPrune(2048, 495, flipM, sliceM, 18, 18);
  prCpSp = bfsPrune(40320, 24, cpM, spM, 10, 10);
  prEpSp = bfsPrune(40320, 24, epM, spM, 10, 10);
}

// ------------------------------------------------------------------- search
// Node budget: the only cut-off, so runs are deterministic (no clock reads).
// One budget per cube, shared by both phases and all depths.
let nodeBudget = 0;
let nodesUsed = 0;
let aborted = false;
let startCube: Cubie;
let bestPath: number[] | null = null;
let bestLen = 25;
// Shared move path, indexed by absolute depth (phase 1 then phase 2).
const PATH = new Int8Array(64);
// Moves allowed after a move of face `last` (6 = none yet): no face twice
// running, and opposite faces only in the order U D, R L, F B (the two faces
// of a pair commute, so the other order would only duplicate sequences).
// Precomputed once: NEXT1[last] lists the phase-1 moves, NEXT2[last] the
// phase-2 move indices into P2_MOVES. With no previous move (last 6) every
// face is allowed.
const NEXT1: number[][] = [];
const NEXT2: number[][] = [];
for (let last = 0; last <= 6; last++) {
  const a1: number[] = []; const a2: number[] = [];
  for (let f = 0; f < 6; f++) {
    if (f === last) continue;
    if (last === 3 && f === 0) continue;
    if (last === 4 && f === 1) continue;
    if (last === 5 && f === 2) continue;
    for (let p = 0; p < 3; p++) a1.push(f * 3 + p);
    for (let k = 0; k < 10; k++) if (((P2_MOVES[k] / 3) | 0) === f) a2.push(k);
  }
  NEXT1.push(a1); NEXT2.push(a2);
}

// Phase-2 DFS with `togo` moves left (exact depth: togo 0 means solved now).
function dfs2(cp: number, ep: number, sp: number, depth: number, togo: number,
    lastFace: number): boolean {
  if (aborted) return false;
  if (++nodesUsed > nodeBudget) { aborted = true; return false; }
  if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
  const h = Math.max(prCpSp[cp * 24 + sp], prEpSp[ep * 24 + sp]);
  if (h > togo) return false;
  const next = NEXT2[lastFace];
  for (let i = 0; i < next.length; i++) {
    const k = next[i];
    const m = P2_MOVES[k];
    PATH[depth] = m;
    if (dfs2(cpM[cp * 10 + k], epM[ep * 10 + k], spM[sp * 10 + k], depth + 1, togo - 1, (m / 3) | 0)) return true;
    if (aborted) return false;
  }
  return false;
}

// Solve inside G1 from the state the phase-1 path reached, trying phase-2
// depths from the lower bound upward while the total stays under bestLen.
function startPhase2(d1: number): void {
  const c = identityCube();
  c.cp = startCube.cp.slice(); c.co = startCube.co.slice();
  c.ep = startCube.ep.slice(); c.eo = startCube.eo.slice();
  for (let i = 0; i < d1; i++) multiplyInto(c, MOVES[PATH[i]]);
  const cp = cpOf(c.cp); const ep = epUDOf(c.ep); const sp = slicePermOf(c.ep);
  const last = d1 === 0 ? 6 : (PATH[d1 - 1] / 3) | 0;
  const d2min = Math.max(prCpSp[cp * 24 + sp], prEpSp[ep * 24 + sp]);
  for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
    if (dfs2(cp, ep, sp, d1, d2, last)) {
      bestPath = Array.from(PATH.subarray(0, d1 + d2));
      bestLen = d1 + d2;
      return;
    }
    if (aborted) return;
  }
}

// Phase-1 DFS to an exact depth (`togo` moves left). At depth d1, if the cube
// is in G1, solve phase 2 — except when the last move was itself a G1 move:
// the state one move earlier was already in G1 and phase 2 was tried there
// with more moves left, so trying again here can only repeat that search.
function dfs1(tw: number, fl: number, sl: number, depth: number, togo: number,
    lastFace: number): void {
  if (aborted) return;
  if (++nodesUsed > nodeBudget) { aborted = true; return; }
  if (togo === 0) {
    if (tw === 0 && fl === 0 && sl === 0 && (depth === 0 || !G1_MOVE[PATH[depth - 1]])) startPhase2(depth);
    return;
  }
  const h = Math.max(prTwSl[tw * 495 + sl], prFlSl[fl * 495 + sl]);
  if (h > togo) return;
  const next = NEXT1[lastFace];
  for (let i = 0; i < next.length; i++) {
    const m = next[i];
    PATH[depth] = m;
    dfs1(twistM[tw * 18 + m], flipM[fl * 18 + m], sliceM[sl * 18 + m], depth + 1, togo - 1, (m / 3) | 0);
    if (aborted) return;
  }
}

// Solve one cube: phase-1 depth d1 from 0 upward (phase 1 never needs more
// than 12), each time solving phase 2 inside the moves left, keeping the
// shortest solution found until the node budget is spent.
function solveCube(cube: Cubie): number[] {
  startCube = cube;
  nodeBudget = 100000000; nodesUsed = 0; aborted = false;
  bestPath = null; bestLen = 25;
  for (let d1 = 0; d1 <= 12 && d1 < bestLen && !aborted; d1++) {
    dfs1(twistOf(cube.co), flipOf(cube.eo), sliceOf(cube.ep), 0, d1, 6);
  }
  return bestPath ?? [];
}

// ---------------------------------------------------------------------- main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruneTables();

for (const id of readdirSync(I).sort()) {
  let text: string;
  try { text = readFileSync(join(I, id, 'cube.txt'), 'utf8'); } catch { continue; }
  const cube = parseFacelets(text.trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAME[m]).join(' ') + '\n');
}
