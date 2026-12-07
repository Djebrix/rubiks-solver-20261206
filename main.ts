// Kociemba two-phase Rubik's Cube solver, written from scratch for
// rubiks-cube-solver-01-run-20261206. Node 22, standard library only.
// One run solves a whole set of 10 cubes inside a single deterministic
// node budget: no clock is ever read, so repeated runs agree byte for byte.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LETTERS = 'URFDLB';

// A cube state is four parallel arrays. Corners sit in slots
// URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges in slots
// UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
// cp[i] / ep[i] say which piece lives in slot i; co[i] (mod 3) and
// eo[i] (mod 2) say how it is twisted there. The solved cube is the
// identity in every array.
function freshState() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function copyState(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() };
}
function solvedState(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// Quarter-turn tables, one per face, in U R F D L B order. Each entry
// lists, for every slot, which slot's piece moves in, plus the twist
// that piece picks up. These six tables are the whole geometry of the
// cube; every other move is built by composing them.
const QTR = [
  { p: [3, 0, 1, 2, 4, 5, 6, 7], o: [0, 0, 0, 0, 0, 0, 0, 0], q: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], r: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { p: [4, 1, 2, 0, 7, 5, 6, 3], o: [2, 0, 0, 1, 1, 0, 0, 2], q: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], r: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { p: [1, 5, 2, 3, 0, 4, 6, 7], o: [1, 2, 0, 0, 2, 1, 0, 0], q: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], r: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { p: [0, 1, 2, 3, 5, 6, 7, 4], o: [0, 0, 0, 0, 0, 0, 0, 0], q: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], r: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { p: [0, 2, 6, 3, 4, 1, 5, 7], o: [0, 1, 2, 0, 0, 2, 1, 0], q: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], r: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { p: [0, 1, 3, 7, 4, 5, 2, 6], o: [0, 0, 1, 2, 0, 0, 2, 1], q: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], r: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Compose two transforms: first b, then a. (a after b).p[i] = a.p[b.p[i]],
// with the twists added along the way.
function after(a, b) {
  const p = new Array(8), o = new Array(8), q = new Array(12), r = new Array(12);
  for (let i = 0; i < 8; i++) { p[i] = a.p[b.p[i]]; o[i] = (a.o[b.p[i]] + b.o[i]) % 3; }
  for (let i = 0; i < 12; i++) { q[i] = a.q[b.q[i]]; r[i] = (a.r[b.q[i]] + b.r[i]) % 2; }
  return { p, o, q, r };
}

// The 18 moves, numbered face * 3 + turn where turn 0 is a quarter turn,
// 1 a half turn, 2 a counter-quarter turn. UNDO[m] is the move that
// reverses m. NAME[m] is its printed form, e.g. "R'".
const TURNS = [];
const UNDO = [];
for (let f = 0; f < 6; f++) {
  let cur = QTR[f];
  for (let t = 0; t < 3; t++) {
    TURNS.push(cur);
    UNDO.push(f * 3 + (2 - t));
    cur = after(cur, QTR[f]);
  }
}
const NAME = TURNS.map((_, m) => LETTERS[(m / 3) | 0] + ['', '2', "'"][m % 3]);
const FACE = TURNS.map((_, m) => (m / 3) | 0);
const OPPOSITE = (a, b) => (a + 3) % 6 === b;

// Scratch space for in-place application; the solver is single-threaded.
const S_P = new Array(8), S_O = new Array(8), S_Q = new Array(12), S_R = new Array(12);
function doMove(s, m) {
  const t = TURNS[m];
  for (let i = 0; i < 8; i++) { S_P[i] = s.cp[t.p[i]]; S_O[i] = (s.co[t.p[i]] + t.o[i]) % 3; }
  for (let i = 0; i < 12; i++) { S_Q[i] = s.ep[t.q[i]]; S_R[i] = (s.eo[t.q[i]] + t.r[i]) % 2; }
  for (let i = 0; i < 8; i++) { s.cp[i] = S_P[i]; s.co[i] = S_O[i]; }
  for (let i = 0; i < 12; i++) { s.ep[i] = S_Q[i]; s.eo[i] = S_R[i]; }
}
function undoMove(s, m) { doMove(s, UNDO[m]); }

// Facelet indices (Kociemba order: U 0-8, R 9-17, F 18-26, D 27-35,
// L 36-44, B 45-53) of the three stickers of each corner slot and the
// two stickers of each edge slot.
const CORNER_SPOTS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_SPOTS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Turn a 54-letter facelet string into a cube state, or null when the
// string does not describe a real cube.
function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== LETTERS[i]) return null;
  const st = freshState();
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    const spots = CORNER_SPOTS[i];
    let twist = 0;
    while (twist < 3 && s[spots[twist]] !== 'U' && s[spots[twist]] !== 'D') twist++;
    if (twist === 3) return null;
    const a = s[spots[twist]];
    const b = s[spots[(twist + 1) % 3]];
    const c = s[spots[(twist + 2) % 3]];
    const j = CORNER_NAMES.findIndex((n) => n[0] === a && n[1] === b && n[2] === c);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    st.cp[i] = j;
    st.co[i] = twist;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_SPOTS[i][0]], b = s[EDGE_SPOTS[i][1]];
    let j = EDGE_NAMES.findIndex((n) => n[0] === a && n[1] === b);
    let flip = 0;
    if (j < 0) {
      j = EDGE_NAMES.findIndex((n) => n[0] === b && n[1] === a);
      flip = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    st.ep[i] = j;
    st.eo[i] = flip;
  }
  return st;
}

// ---- Coordinates: small numbers that summarise a cube for the search ----
// twist: base-3 value of the first seven corner twists (0..2186).
// flip:  base-2 value of the first eleven edge flips (0..2047).
// slice: 494 minus the combinatorial rank of the four middle-slice edges
//   (FR, FL, BL, BR) among the twelve edge slots, so solved is 0 (0..494).
// cperm: Lehmer rank of the corner permutation (0..40319).
// ueperm: Lehmer rank of the eight U/D edges (0..40319).
// sperm: Lehmer rank of the four middle-slice edges (0..23).
const P3 = [1, 3, 9, 27, 81, 243, 729, 2187];
const P2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048];
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push(new Array(13).fill(0));
  BINOM[n][0] = 1;
  for (let k = 1; k <= n; k++) BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
const binom = (n, k) => (k < 0 || k > n || n < 0 ? 0 : BINOM[n][k]);

function twistCoord(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v += co[i] * P3[i];
  return v;
}
function flipCoord(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v += eo[i] * P2[i];
  return v;
}
function sliceCoord(ep) {
  const at = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) at.push(i);
  return 494 - (binom(at[0], 1) + binom(at[1], 2) + binom(at[2], 3) + binom(at[3], 4));
}
function lehmerRank(p) {
  const n = p.length;
  let rank = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    rank += smaller * FACT[n - 1 - i];
  }
  return rank;
}
function cpermCoord(cp) { return lehmerRank(cp); }
function uepermCoord(ep) { return lehmerRank(ep.slice(0, 8)); }
function spermCoord(ep) { return lehmerRank([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]); }

// Inverse constructors: build a bare state that realises one coordinate.
// Only used while filling the move tables at startup.
function stateFromTwist(t) {
  const st = freshState();
  let sum = 0;
  for (let i = 0; i < 7; i++) { st.co[i] = t % 3; sum += st.co[i]; t = (t / 3) | 0; }
  st.co[7] = (3 - (sum % 3)) % 3;
  return st;
}
function stateFromFlip(f) {
  const st = freshState();
  let sum = 0;
  for (let i = 0; i < 11; i++) { st.eo[i] = f % 2; sum += st.eo[i]; f = (f / 2) | 0; }
  st.eo[11] = sum % 2;
  return st;
}
function stateFromSlice(s) {
  const st = freshState();
  let rest = 494 - s;
  const pick = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (binom(n + 1, k) <= rest) n++;
    pick[k - 1] = n;
    rest -= binom(n, k);
  }
  const sliceSlots = new Set(pick);
  let ud = 0, mid = 8;
  for (let i = 0; i < 12; i++) st.ep[i] = sliceSlots.has(i) ? mid++ : ud++;
  return st;
}
function permFromRank(rank, n) {
  const free = [];
  for (let i = 0; i < n; i++) free.push(i);
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (rank / f) | 0;
    rank -= idx * f;
    out.push(free.splice(idx, 1)[0]);
  }
  return out;
}

// ---- Move tables: where each coordinate goes under each move ----
// Phase 1 uses all 18 moves; phase 2 only the ten moves of G1
// (U, U2, U', D, D2, D', R2, L2, F2, B2), which preserve the G1 property.
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const TWIST_TAB = new Uint16Array(2187 * 18);
const FLIP_TAB = new Uint16Array(2048 * 18);
const SLICE_TAB = new Uint16Array(495 * 18);
const CPERM_TAB = new Uint16Array(40320 * 10);
const UEPERM_TAB = new Uint16Array(40320 * 10);
const SPERM_TAB = new Uint8Array(24 * 10);

function fillMoveTables() {
  for (let t = 0; t < 2187; t++) {
    const st = stateFromTwist(t);
    for (let m = 0; m < 18; m++) {
      doMove(st, m);
      TWIST_TAB[t * 18 + m] = twistCoord(st.co);
      undoMove(st, m);
    }
  }
  for (let f = 0; f < 2048; f++) {
    const st = stateFromFlip(f);
    for (let m = 0; m < 18; m++) {
      doMove(st, m);
      FLIP_TAB[f * 18 + m] = flipCoord(st.eo);
      undoMove(st, m);
    }
  }
  for (let s = 0; s < 495; s++) {
    const st = stateFromSlice(s);
    for (let m = 0; m < 18; m++) {
      doMove(st, m);
      SLICE_TAB[s * 18 + m] = sliceCoord(st.ep);
      undoMove(st, m);
    }
  }
  for (let p = 0; p < 40320; p++) {
    const st = freshState();
    st.cp = permFromRank(p, 8);
    for (let k = 0; k < 10; k++) {
      doMove(st, G1_MOVES[k]);
      CPERM_TAB[p * 10 + k] = cpermCoord(st.cp);
      undoMove(st, G1_MOVES[k]);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const st = freshState();
    st.ep = permFromRank(e, 8).concat([8, 9, 10, 11]);
    for (let k = 0; k < 10; k++) {
      doMove(st, G1_MOVES[k]);
      UEPERM_TAB[e * 10 + k] = uepermCoord(st.ep);
      undoMove(st, G1_MOVES[k]);
    }
  }
  for (let p = 0; p < 24; p++) {
    const st = freshState();
    const q = permFromRank(p, 4);
    st.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8 + q[0], 8 + q[1], 8 + q[2], 8 + q[3]];
    for (let k = 0; k < 10; k++) {
      doMove(st, G1_MOVES[k]);
      SPERM_TAB[p * 10 + k] = spermCoord(st.ep);
      undoMove(st, G1_MOVES[k]);
    }
  }
}

// ---- Pruning tables: BFS distances to the goal in coordinate space ----
// Phase 1: three pair tables — (slice, twist), (slice, flip), (twist, flip).
// Phase 2: one table per coordinate inside G1.
const PRUNE_ST = new Uint8Array(495 * 2187);
const PRUNE_SF = new Uint8Array(495 * 2048);
const PRUNE_TF = new Uint8Array(2187 * 2048);
const PRUNE_CP = new Uint8Array(40320);
const PRUNE_UE = new Uint8Array(40320);
const PRUNE_SP = new Uint8Array(24);

function bfsPairs(nA, nB, tabA, tabB, dist) {
  dist.fill(255);
  dist[0] = 0;
  const queue = new Int32Array(nA * nB);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const a = (s / nB) | 0, b = s % nB;
    const d = dist[s] + 1;
    for (let m = 0; m < 18; m++) {
      const ns = tabA[a * 18 + m] * nB + tabB[b * 18 + m];
      if (dist[ns] === 255) { dist[ns] = d; queue[tail++] = ns; }
    }
  }
}

function bfsSingle(n, tab, nMoves, dist) {
  dist.fill(255);
  dist[0] = 0;
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s] + 1;
    for (let k = 0; k < nMoves; k++) {
      const ns = tab[s * nMoves + k];
      if (dist[ns] === 255) { dist[ns] = d; queue[tail++] = ns; }
    }
  }
}

function fillPruneTables() {
  bfsPairs(495, 2187, SLICE_TAB, TWIST_TAB, PRUNE_ST);
  bfsPairs(495, 2048, SLICE_TAB, FLIP_TAB, PRUNE_SF);
  bfsPairs(2187, 2048, TWIST_TAB, FLIP_TAB, PRUNE_TF);
  bfsSingle(40320, CPERM_TAB, 10, PRUNE_CP);
  bfsSingle(40320, UEPERM_TAB, 10, PRUNE_UE);
  bfsSingle(24, SPERM_TAB, 10, PRUNE_SP);
}

// ---- Search: node-budgeted iterative-deepening two-phase search ----
// The only budget is a count of visited nodes, shared across the whole
// run. `overBudget` unwinds the recursion as soon as the cap is hit.
let visited = 0;
let visitCap = 0;
let overBudget = false;
const LEG1 = new Array(13).fill(0); // phase-1 moves of the current attempt
const LEG2 = new Array(19).fill(0); // phase-2 moves of the current attempt
let hitLeg1 = null;
let hitLeg2 = null;

// The phase-1 search state: a cube plus its three phase-1 coordinates,
// kept in step with the cube through the move tables.
let WORK = null;
function stepWork(m) {
  doMove(WORK, m);
  WORK.tw = TWIST_TAB[WORK.tw * 18 + m];
  WORK.fl = FLIP_TAB[WORK.fl * 18 + m];
  WORK.sl = SLICE_TAB[WORK.sl * 18 + m];
}
function backWork(m) { stepWork(UNDO[m]); }

// Phase 2: deepen from the pruning lower bound until a solution appears
// or the depth limit is exhausted.
function finishInG1(cp0, ue0, sp0, depthLimit) {
  const low = Math.max(PRUNE_CP[cp0], PRUNE_UE[ue0], PRUNE_SP[sp0]);
  for (let target = low; target <= depthLimit; target++) {
    if (deepen2(0, target, cp0, ue0, sp0)) return target;
  }
  return -1;
}

function deepen2(depth, target, cp, ue, sp) {
  if (overBudget) return false;
  if (++visited > visitCap) { overBudget = true; return false; }
  if (depth === target) return cp === 0 && ue === 0 && sp === 0;
  if (Math.max(PRUNE_CP[cp], PRUNE_UE[ue], PRUNE_SP[sp]) > target - depth) return false;
  const prevFace = depth === 0 ? -1 : FACE[LEG2[depth - 1]];
  for (let k = 0; k < 10; k++) {
    const m = G1_MOVES[k];
    const f = FACE[m];
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPPOSITE(f, prevFace) && f < prevFace) continue;
    LEG2[depth] = m;
    if (deepen2(depth + 1, target, CPERM_TAB[cp * 10 + k], UEPERM_TAB[ue * 10 + k], SPERM_TAB[sp * 10 + k])) return true;
    if (overBudget) return false;
  }
  return false;
}

// Phase 1: depth-first to exactly `target` moves. At a node already in G1,
// try to finish with phase 2 within the remaining length.
function deepen1(depth, target, maxLen) {
  if (overBudget) return false;
  if (++visited > visitCap) { overBudget = true; return false; }
  if (depth === target) {
    if (WORK.tw === 0 && WORK.fl === 0 && WORK.sl === 0) {
      const d2 = finishInG1(cpermCoord(WORK.cp), uepermCoord(WORK.ep), spermCoord(WORK.ep), maxLen - depth);
      if (d2 >= 0) {
        hitLeg1 = LEG1.slice(0, depth);
        hitLeg2 = LEG2.slice(0, d2);
        return true;
      }
    }
    return false;
  }
  const bound = Math.max(
    PRUNE_ST[WORK.sl * 2187 + WORK.tw],
    PRUNE_SF[WORK.sl * 2048 + WORK.fl],
    PRUNE_TF[WORK.tw * 2048 + WORK.fl],
  );
  if (bound > target - depth) return false;
  const prevFace = depth === 0 ? -1 : FACE[LEG1[depth - 1]];
  for (let m = 0; m < 18; m++) {
    const f = FACE[m];
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPPOSITE(f, prevFace) && f < prevFace) continue;
    stepWork(m);
    LEG1[depth] = m;
    if (deepen1(depth + 1, target, maxLen)) return true;
    backWork(m);
    if (overBudget) return false;
  }
  return false;
}

// Try the given phase-1 depths in order. Returns the move list, or
// { cut: true } when the node cap stopped the search, { cut: false }
// when the search ran out and no solution of that length exists.
const ORDER_SHORT = [11, 10, 12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const ORDER_LONG = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const ORDER_NO12 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
function hunt(start, maxLen, order) {
  for (const d1 of order) {
    if (d1 > maxLen) continue;
    WORK = copyState(start);
    WORK.tw = twistCoord(WORK.co);
    WORK.fl = flipCoord(WORK.eo);
    WORK.sl = sliceCoord(WORK.ep);
    hitLeg1 = null;
    hitLeg2 = null;
    if (deepen1(0, d1, maxLen)) return { sol: hitLeg1.concat(hitLeg2) };
    if (overBudget) return { cut: true };
  }
  return { cut: false };
}

// ---- Budgets (nodes) ----
// One global cap bounds the whole run; per-cube caps keep a single hard
// cube from starving the rest. Stage A finds a first solution for every
// cube; later passes only run while budget remains.
const TOTAL_NODES = 75000000;
const FIRST_A = 5000000; // first solution, target 20
const FIRST_B = 8000000; // retry, target 22
const FIRST_C = 10000000; // last resort, target 26
const TRY_LONG = 2000000; // one shortening attempt, target >= 21
const TRY_20 = 2000000; // one shortening attempt, target 20
const TRY_SHORT = 4000000; // one shortening attempt, target <= 19

function firstSolution(cube) {
  const mark = visited;
  overBudget = false;
  visitCap = Math.min(TOTAL_NODES, mark + FIRST_A);
  let r = hunt(cube, 20, ORDER_SHORT);
  if (r.sol) return r.sol;
  overBudget = false;
  visitCap = Math.min(TOTAL_NODES, mark + FIRST_B);
  r = hunt(cube, 22, ORDER_LONG);
  if (r.sol) return r.sol;
  overBudget = false;
  visitCap = Math.min(TOTAL_NODES, mark + FIRST_C);
  r = hunt(cube, 26, ORDER_LONG);
  return r.sol ?? null;
}

// ---- Driver ----
const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

fillMoveTables();
fillPruneTables();

// Stage A: a valid solution for every cube, before any shortening.
const ids = readdirSync(IN_DIR).sort();
const cubes = [];
const best = [];
for (const id of ids) {
  const facelets = readFileSync(join(IN_DIR, id, 'cube.txt'), 'utf8').trim();
  const parsed = parseFacelets(facelets);
  cubes.push(parsed);
  best.push(parsed === null ? null : firstSolution(parsed));
}

// Stage B: shorten round-robin, one move at a time. A cube is closed when
// its solution is short enough (16 or fewer), when its target is proven
// impossible, or when one attempt at its target ran out of budget.
const closed = best.map((b) => b === null || b.length <= 16);
for (let round = 0; round < 5; round++) {
  let anyOpen = false;
  for (let i = 0; i < cubes.length; i++) {
    if (closed[i] || cubes[i] === null || best[i] === null) continue;
    if (visited >= TOTAL_NODES) break;
    anyOpen = true;
    const target = best[i].length - 1;
    if (target < 16) { closed[i] = true; continue; }
    overBudget = false;
    const cap = target >= 21 ? TRY_LONG : target === 20 ? TRY_20 : TRY_SHORT;
    const order = target >= 21 ? ORDER_LONG : target === 20 ? ORDER_SHORT : ORDER_NO12;
    visitCap = Math.min(TOTAL_NODES, visited + cap);
    const r = hunt(cubes[i], target, order);
    if (r.sol) {
      best[i] = r.sol;
      if (best[i].length <= 16) closed[i] = true;
    } else {
      closed[i] = true;
    }
  }
  if (!anyOpen) break;
}

// Write every answer, after replaying it on a fresh copy of the cube.
for (let i = 0; i < ids.length; i++) {
  let text = '\n';
  if (cubes[i] !== null && best[i] !== null) {
    const check = copyState(cubes[i]);
    for (const m of best[i]) doMove(check, m);
    if (solvedState(check)) text = best[i].map((m) => NAME[m]).join(' ') + '\n';
  }
  mkdirSync(join(OUT_DIR, ids[i]), { recursive: true });
  writeFileSync(join(OUT_DIR, ids[i], 'solution.txt'), text);
}
