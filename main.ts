// Nonogram solver: exact line solving (dynamic programming over block
// placements) to a fixed point, then depth-first search branching on whole
// line placements. Deterministic: every budget is counted in search nodes,
// never in wall-clock time; no clock reads, no randomness anywhere.
//
// Usage (as the harness runs it): node /bot/main.ts, reading
// /input/<id>/puzzle.txt and writing /output/<id>/solution.txt.
// Locally: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Puzzle parsing
// ---------------------------------------------------------------------------
// puzzle.txt: "<width> <height>", then one clue line per row (top to bottom),
// then one per column (left to right). A clue is space-separated block
// lengths; "0" means an empty line (no blocks).
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Exact line solving
// ---------------------------------------------------------------------------
// Solve one line exactly against its clue. `line` holds UNKNOWN/FILLED/EMPTY
// per cell; `out` (same length) receives the line with every cell all
// consistent placements agree on filled in, UNKNOWN where placements differ.
// Returns false when no placement of the blocks fits the known cells
// (contradiction), true otherwise.
//
// Method: forward table fwd[j][i] = the first j blocks fit inside cells
// [0, i); backward table bwd[j][i] = blocks j..k-1 fit inside cells [i, L).
// A cell can be empty iff some split point j lets the blocks before it fit
// to its left and the blocks from j on fit to its right; a cell can be filled
// iff some block covers it with both sides fitting. Cells that can be only
// one way are settled.
function solveLineInto(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  // Prefix counts of known EMPTY / FILLED cells, for O(1) range checks.
  const preE = new Int32Array(L + 1);
  const preF = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => preE[b] - preE[a] === 0;
  const noFilled = (a, b) => preF[b] - preF[a] === 0;

  // Forward: fwd[j * W1 + i].
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      // Cell i-1 left empty, first j blocks already placed before it.
      if (fwd[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = 1;
      // Or block j-1 ends exactly at i.
      const s = i - len;
      if (ok === 0 && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1 ? 1 : 0;
        else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1) ok = 1;
      }
      fwd[base + i] = ok;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // Backward: bwd[j * W2 + i].
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      // Cell i left empty, blocks j.. placed after it.
      if (line[i] !== FILLED && bwd[base + i + 1] === 1) ok = 1;
      // Or block j starts exactly at i.
      const e = i + len;
      if (ok === 0 && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1 ? 1 : 0;
        else if (e < L && line[e] !== FILLED && bwd[next + e + 1] === 1) ok = 1;
      }
      bwd[base + i] = ok;
    }
  }

  // Which cells may be empty: a split j with the first j blocks fitting in
  // [0, c) and blocks j.. fitting in [c + 1, L).
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  // Which cells may be filled: covered by some block whose left and right
  // sides both fit. Mark covered ranges with a difference array.
  const diff = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    const prev = j * W1;
    const next = (j + 1) * W2;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left =
        j === 0
          ? fwd[s] === 1
          : s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1
          ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      if (!right) continue;
      diff[s]++;
      diff[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += diff[c];
    const canF = run > 0;
    const canE = canEmpty[c] === 1;
    const known = line[c];
    if (known === FILLED) {
      if (!canF) return false;
      out[c] = FILLED;
    } else if (known === EMPTY) {
      if (!canE) return false;
      out[c] = EMPTY;
    } else {
      if (!canF && !canE) return false;
      out[c] = canF && !canE ? FILLED : !canF && canE ? EMPTY : UNKNOWN;
    }
  }
  return true;
}

// The block lengths a fully known line actually has (for a cheap check of a
// line whose last cell was just settled by a perpendicular line).
function lineClueOf(line) {
  const out = [];
  let n = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === FILLED) n++;
    else if (n > 0) {
      out.push(n);
      n = 0;
    }
  }
  if (n > 0) out.push(n);
  return out;
}

function sameClue(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Placement counting and enumeration (for branching)
// ---------------------------------------------------------------------------
// Number of placements of the clue's blocks consistent with the known cells,
// capped: returns cap + 1 when there are more than cap. Counting DP mirroring
// the forward table, with the two cases (cell i-1 empty / block ends at i)
// disjoint, so the counts add.
function countPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const preE = new Int32Array(L + 1);
  const preF = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => preE[b] - preE[a] === 0;
  const noFilled = (a, b) => preF[b] - preF[a] === 0;
  const W1 = L + 1;
  const cnt = new Float64Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let v = 0;
      if (line[i - 1] !== FILLED) v += cnt[base + i - 1];
      const s = i - len;
      if (s >= 0 && noEmpty(s, i)) {
        if (j === 1) v += cnt[s];
        else if (s >= 1 && line[s - 1] !== FILLED) v += cnt[prev + s - 1];
      }
      cnt[base + i] = v > cap ? cap + 1 : v;
    }
  }
  return cnt[k * W1 + L];
}

// Every placement of the clue's blocks consistent with the known cells, as
// full line states (FILLED inside blocks, EMPTY elsewhere), in a fixed order
// (block starts ascending). Stops after `limit` placements and reports
// overflow so the caller can fall back to single-cell branching.
function enumeratePlacements(line, clue, limit) {
  const L = line.length;
  const k = clue.length;
  const preE = new Int32Array(L + 1);
  const preF = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => preE[b] - preE[a] === 0;
  const noFilled = (a, b) => preF[b] - preF[a] === 0;
  // Minimum cells the blocks from j on still need (blocks + separators).
  const minRest = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) {
    minRest[j] = minRest[j + 1] + clue[j] + (j + 1 < k ? 1 : 0);
  }
  const starts = new Int32Array(k);
  const out = [];
  let overflow = false;
  const rec = (j, pos) => {
    if (overflow) return;
    if (out.length >= limit) {
      overflow = true;
      return;
    }
    if (j === k) {
      // The tail after the last block (starting at its end) holds no filled
      // cell. With no blocks at all the tail is the whole line; a block
      // ending exactly at L leaves an empty tail.
      const tail = pos > 0 ? pos - 1 : 0;
      if (!noFilled(tail, L)) return;
      const state = new Int8Array(L).fill(EMPTY);
      for (let b = 0; b < k; b++) {
        for (let i = 0; i < clue[b]; i++) state[starts[b] + i] = FILLED;
      }
      out.push(state);
      return;
    }
    const len = clue[j];
    // Leave room for this block, the separator after it (unless it is the
    // last block) and the minimum the remaining blocks still need.
    for (let s = pos; s + len + (j + 1 < k ? 1 : 0) + minRest[j + 1] <= L; s++) {
      // Gap [pos, s) must hold no filled cell; the separator after this
      // block (unless it is the last) must not be filled either.
      if (!noFilled(pos, s)) continue;
      if (!noEmpty(s, s + len)) continue;
      const e = s + len;
      if (j + 1 < k && (e >= L || line[e] === FILLED)) continue;
      starts[j] = s;
      rec(j + 1, e + 1);
      if (overflow) return;
    }
  };
  rec(0, 0);
  return { placements: out, overflow };
}

// ---------------------------------------------------------------------------
// Propagation to a fixed point, with dirty lines
// ---------------------------------------------------------------------------
class Solver {
  constructor(puzzle) {
    this.p = puzzle;
    const { width: w, height: h } = puzzle;
    this.rowBuf = new Int8Array(w);
    this.rowOut = new Int8Array(w);
    this.colBuf = new Int8Array(h);
    this.colOut = new Int8Array(h);
  }

  // Line-solve dirty lines until nothing moves. Returns 'solved' (no unknown
  // cell left), 'stuck' (unknowns remain, nothing more settles) or
  // 'contradiction'. Mutates grid and the dirty arrays.
  propagate(grid, rowDirty, colDirty) {
    const { width: W, height: H, rows, cols } = this.p;
    for (let changed = true; changed; ) {
      changed = false;
      for (let y = 0; y < H; y++) {
        if (!rowDirty[y]) continue;
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          this.rowBuf[x] = grid[y * W + x];
          if (this.rowBuf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) {
          if (!sameClue(lineClueOf(this.rowBuf), rows[y])) return 'contradiction';
          continue;
        }
        if (!solveLineInto(this.rowBuf, rows[y], this.rowOut)) return 'contradiction';
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x]) {
            grid[y * W + x] = this.rowOut[x];
            colDirty[x] = 1;
            changed = true;
          }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!colDirty[x]) continue;
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          this.colBuf[y] = grid[y * W + x];
          if (this.colBuf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) {
          if (!sameClue(lineClueOf(this.colBuf), cols[x])) return 'contradiction';
          continue;
        }
        if (!solveLineInto(this.colBuf, cols[x], this.colOut)) return 'contradiction';
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y]) {
            grid[y * W + x] = this.colOut[y];
            rowDirty[y] = 1;
            changed = true;
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return 'solved';
  }

  // Pick the branching move: the unsolved line (row or column) with the
  // fewest consistent placements (count capped at COUNT_CAP), ties broken by
  // fewer unknown cells, then rows before columns, then lower index. Returns
  // { moves } where each move is a list of [cellIndex, value] pairs to try in
  // order, or null when nothing is unknown.
  chooseBranch(grid) {
    const { width: W, height: H, rows, cols } = this.p;
    const COUNT_CAP = 64;
    // First pass (cheap): unknown-cell counts per line, and the minimum.
    // Placement counting is the dear part, so only lines whose unknown count
    // is near the minimum are counted at all; lines with many more unknown
    // cells almost always have many more placements anyway.
    const cands = [];
    let minUnknown = Infinity;
    for (let y = 0; y < H; y++) {
      let unknown = 0;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) unknown++;
      if (unknown > 0) {
        cands.push({ isRow: true, idx: y, unknown });
        if (unknown < minUnknown) minUnknown = unknown;
      }
    }
    for (let x = 0; x < W; x++) {
      let unknown = 0;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) unknown++;
      if (unknown > 0) {
        cands.push({ isRow: false, idx: x, unknown });
        if (unknown < minUnknown) minUnknown = unknown;
      }
    }
    if (cands.length === 0) return null;
    let best = null; // { isRow, idx, count, unknown }
    // Count placements only for the lines with the fewest unknown cells
    // (at most 16 of them, in fixed order): counting every near-minimal
    // line each node is the dear part, and the fewest-unknown lines are
    // the most constrained anyway.
    let counted = 0;
    for (const cand of cands) {
      if (cand.unknown !== minUnknown || counted >= 16) continue;
      counted++;
      const { isRow, idx } = cand;
      const line = isRow ? this.rowBuf : this.colBuf;
      if (isRow) {
        for (let x = 0; x < W; x++) line[x] = grid[idx * W + x];
      } else {
        for (let y = 0; y < H; y++) line[y] = grid[y * W + idx];
      }
      const clue = isRow ? rows[idx] : cols[idx];
      const count = countPlacements(line, clue, COUNT_CAP);
      if (
        best === null ||
        count < best.count ||
        (count === best.count && cand.unknown < best.unknown) ||
        (count === best.count && cand.unknown === best.unknown && isRow && !best.isRow) ||
        (count === best.count && cand.unknown === best.unknown && isRow === best.isRow && idx < best.idx)
      ) {
        best = { isRow, idx, count, unknown: cand.unknown };
      }
    }
    // No counted candidate (cannot happen: the minimum-unknown line is
    // always within range), but fall back to it rather than giving up.
    if (best === null) {
      const cand = cands[0];
      best = { isRow: cand.isRow, idx: cand.idx, count: COUNT_CAP + 1, unknown: cand.unknown };
    }
    // Enumerate this line's placements; too many means falling back to a
    // single unknown cell of the same line (filled first, then empty).
    const line = best.isRow ? this.rowBuf : this.colBuf;
    if (best.isRow) {
      for (let x = 0; x < W; x++) line[x] = grid[best.idx * W + x];
    } else {
      for (let y = 0; y < H; y++) line[y] = grid[y * W + best.idx];
    }
    const clue = best.isRow ? rows[best.idx] : cols[best.idx];
    const { placements, overflow } = enumeratePlacements(line, clue, 512);
    const moves = [];
    if (!overflow && placements.length > 0) {
      for (const st of placements) {
        const move = [];
        if (best.isRow) {
          for (let x = 0; x < W; x++) move.push([best.idx * W + x, st[x]]);
        } else {
          for (let y = 0; y < H; y++) move.push([y * W + best.idx, st[y]]);
        }
        moves.push(move);
      }
      return { moves };
    }
    // Fallback: first unknown cell of the chosen line, both values.
    let cell = -1;
    if (best.isRow) {
      for (let x = 0; x < W; x++) {
        if (grid[best.idx * W + x] === UNKNOWN) {
          cell = best.idx * W + x;
          break;
        }
      }
    } else {
      for (let y = 0; y < H; y++) {
        if (grid[y * W + best.idx] === UNKNOWN) {
          cell = y * W + best.idx;
          break;
        }
      }
    }
    if (cell < 0) return null;
    return { moves: [[[cell, FILLED]], [[cell, EMPTY]]] };
  }

  // Full probing on `grid`, which must already be propagated to a fixed
  // point. Every unknown cell is tried filled and empty, each trial
  // propagated: a value that contradicts is ruled out (the other value's
  // propagated grid is adopted), and cells both trials agree on are
  // settled. Passes repeat until one settles nothing. Deterministic: cells
  // in fixed order, and every trial is charged to the shared work budget.
  // Stops early when a pass settles almost nothing while many cells are
  // still unknown (probing is unproductive on that puzzle: the trials are
  // better spent elsewhere). Returns 'solved' | 'stuck' | 'contradiction' |
  // 'budget' (the trial budget ran out).
  probe(grid, trialBudget, shared) {
    const { width: W, height: H } = this.p;
    let trials = 0;
    for (;;) {
      let settled = 0;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (trials >= trialBudget || shared.used >= shared.cap) return 'budget';
        const y = (cell / W) | 0;
        const x = cell % W;
        const gA = grid.slice();
        gA[cell] = FILLED;
        const rdA = new Uint8Array(H);
        rdA[y] = 1;
        const cdA = new Uint8Array(W);
        cdA[x] = 1;
        trials++;
        shared.used++;
        const stA = this.propagate(gA, rdA, cdA);
        if (stA === 'solved') {
          grid.set(gA);
          return 'solved';
        }
        if (trials >= trialBudget || shared.used >= shared.cap) return 'budget';
        const gB = grid.slice();
        gB[cell] = EMPTY;
        const rdB = new Uint8Array(H);
        rdB[y] = 1;
        const cdB = new Uint8Array(W);
        cdB[x] = 1;
        trials++;
        shared.used++;
        const stB = this.propagate(gB, rdB, cdB);
        if (stB === 'solved') {
          grid.set(gB);
          return 'solved';
        }
        if (stA === 'contradiction' && stB === 'contradiction') return 'contradiction';
        if (stA === 'contradiction') {
          grid.set(gB);
          settled++;
          continue;
        }
        if (stB === 'contradiction') {
          grid.set(gA);
          settled++;
          continue;
        }
        // Settle the cells both trials agree on, then propagate them.
        const rd = new Uint8Array(H);
        const cd = new Uint8Array(W);
        let any = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && gA[i] !== UNKNOWN && gA[i] === gB[i]) {
            grid[i] = gA[i];
            rd[(i / W) | 0] = 1;
            cd[i % W] = 1;
            any = true;
            settled++;
          }
        }
        if (any) {
          const st = this.propagate(grid, rd, cd);
          if (st === 'solved') return 'solved';
          if (st === 'contradiction') return 'contradiction';
        }
      }
      let unknown = 0;
      for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unknown++;
      if (settled === 0) return 'stuck';
      // A pass that settles a handful of cells out of a thousand still
      // unknown is not going anywhere: stop probing this puzzle.
      if (settled < 8 && unknown > 1000) return 'stuck';
    }
  }

  // Solve one puzzle within a node budget (one node = one propagation,
  // whether at a search node or while probing a branch). Returns { grid,
  // solved, nodes }: `grid` is a full solution when solved, else the
  // line-solved partial grid (unknowns left UNKNOWN).
  //
  // Search: at each node the branch line's every placement is probed (the
  // placement applied, then propagated). Placements that contradict drop
  // out; cells every surviving placement agrees on are settled in the
  // grid before branching, so the search only branches once the probing
  // has squeezed out everything it can. A single surviving placement is
  // adopted outright, with no branch at all.
  solve(nodeBudget, trialBudget, shared) {
    const { width: W, height: H } = this.p;
    const grid = new Int8Array(W * H);
    let nodes = 0;
    // The search budget is cut down when probing leaves a large core: a
    // core of hundreds of unknown cells is not going to fall to exhaustive
    // search in the time available, so the nodes are better not spent.
    let budget = nodeBudget;
    const charge = () => {
      nodes++;
      shared.used++;
      return nodes < budget && shared.used < shared.cap;
    };
    const emptyDirty = () => ({ rd: new Uint8Array(H), cd: new Uint8Array(W) });
    const dfs = (g, rowDirty, colDirty) => {
      if (!charge()) return null;
      const status = this.propagate(g, rowDirty, colDirty);
      if (status === 'contradiction') return null;
      if (status === 'solved') return g;
      // Probing loop: keep probing and settling common cells until a branch
      // is needed. Each pass settles at least one cell or branches, so the
      // loop always terminates.
      for (;;) {
        const branch = this.chooseBranch(g);
        if (branch === null) return null;
        const survivors = [];
        for (const move of branch.moves) {
          const g2 = g.slice();
          const rd = new Uint8Array(H);
          const cd = new Uint8Array(W);
          for (const [cell, value] of move) {
            if (g2[cell] !== value) {
              g2[cell] = value;
              rd[(cell / W) | 0] = 1;
              cd[cell % W] = 1;
            }
          }
          if (!charge()) return null;
          const st = this.propagate(g2, rd, cd);
          if (st === 'contradiction') continue;
          if (st === 'solved') return g2;
          survivors.push(g2);
        }
        if (survivors.length === 0) return null;
        if (survivors.length === 1) {
          // Only one placement survives: adopt it and probe again.
          g = survivors[0];
          continue;
        }
        // Settle the cells every surviving placement agrees on.
        let settled = false;
        const rd = new Uint8Array(H);
        const cd = new Uint8Array(W);
        for (let cell = 0; cell < g.length; cell++) {
          if (g[cell] !== UNKNOWN) continue;
          const v = survivors[0][cell];
          if (v === UNKNOWN) continue;
          let agree = true;
          for (let s = 1; s < survivors.length; s++) {
            if (survivors[s][cell] !== v) {
              agree = false;
              break;
            }
          }
          if (agree) {
            g[cell] = v;
            rd[(cell / W) | 0] = 1;
            cd[cell % W] = 1;
            settled = true;
          }
        }
        if (!settled) {
          // Nothing more to squeeze: branch on the survivors, in order.
          for (const s of survivors) {
            const d = emptyDirty();
            const found = dfs(s, d.rd, d.cd);
            if (found !== null) return found;
            if (nodes >= budget || shared.used >= shared.cap) return null;
          }
          return null;
        }
        // Progress: propagate the settled cells, then probe again.
        if (!charge()) return null;
        const st = this.propagate(g, rd, cd);
        if (st === 'contradiction') return null;
        if (st === 'solved') return g;
      }
    };
    // Root propagation, then full probing, then search on what is left.
    // Probing is what cracks the mid-size puzzles: it settles nearly the
    // whole grid there, leaving a small core the search finishes at once.
    const rootStatus = this.propagate(grid, new Uint8Array(H).fill(1), new Uint8Array(W).fill(1));
    if (rootStatus === 'solved') return { grid, solved: true, nodes };
    if (rootStatus !== 'contradiction') {
      const probeStatus = this.probe(grid, trialBudget, shared);
      if (probeStatus === 'solved') return { grid, solved: true, nodes };
      if (probeStatus !== 'contradiction') {
        let unknown = 0;
        for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unknown++;
        if (unknown > 600) budget = Math.min(budget, 2000);
        const d = emptyDirty();
        const solved = dfs(grid, d.rd, d.cd);
        if (solved !== null) return { grid: solved, solved: true, nodes };
      }
    }
    // Fallback: the line-solved partial grid, so the answer is at least a
    // valid formatted grid (it scores 0, but deterministically).
    const partial = new Int8Array(W * H);
    this.propagate(partial, new Uint8Array(H).fill(1), new Uint8Array(W).fill(1));
    return { grid: partial, solved: false, nodes };
  }
}

// Node budget per puzzle, by area (bigger puzzles get more search). One node
// is one propagation at one search node; the shared cap bounds the whole
// run's work, so the total stays well inside the 60 s wall on 1 CPU. The
// big puzzles get a moderate node budget: after probing, a 60-70 puzzle's
// remaining core is far too large for exhaustive search, so extra nodes
// there mostly burn the wall the other puzzles need.
function nodeBudgetFor(area) {
  if (area <= 900) return 4000;
  if (area <= 2500) return 12000;
  return 4000;
}

// Trial budget for full probing, by area: the mid-size puzzles need on the
// order of 15,000 trials to cascade to a small core; the big ones are
// abandoned by the probe's own early-stop rule long before this cap.
function trialBudgetFor(area) {
  if (area <= 900) return 6000;
  if (area <= 2500) return 30000;
  return 40000;
}
const SHARED_NODE_CAP = 150000;

// ---------------------------------------------------------------------------
// Main: solve every instance, smallest first
// ---------------------------------------------------------------------------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(INPUT_DIR).sort();
const puzzles = ids.map((id) => {
  const text = readFileSync(join(INPUT_DIR, id, 'puzzle.txt'), 'utf8');
  const p = parsePuzzle(text);
  return { id, puzzle: p, area: p.width * p.height };
});
// Smallest first: easy instances bank their answers early and the big ones
// get the remaining shared budget.
puzzles.sort((a, b) => a.area - b.area || (a.id < b.id ? -1 : 1));

const shared = { used: 0, cap: SHARED_NODE_CAP };
for (const { id, puzzle, area } of puzzles) {
  const solver = new Solver(puzzle);
  const { grid, solved } = solver.solve(nodeBudgetFor(area), trialBudgetFor(area), shared);
  const lines = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) {
      row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    }
    lines.push(row);
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), lines.join('\n') + '\n');
}
