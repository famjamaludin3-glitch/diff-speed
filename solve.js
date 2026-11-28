// A faster drop-in for make.fun's makefun-diff 1.0.0: run(input) returns,
// for every case's input { old, new }, exactly the patch makefun-diff
// 1.0.0 returns, as one JSON string. The rule it reproduces, line for
// line, is the one makefun-diff's index.js states in its header:
//
//   * Lines: a text is cut after every "\n" (the only separator; a "\r"
//     is part of its line), and a last line with no "\n" is a line too.
//     Two lines are equal only when they are the same code units,
//     their "\n" (or its absence) included.
//   * The edit script: the common prefix of lines is kept, then the
//     common suffix of the lines left; between them, Myers's greedy
//     search from the first lines, which keeps on each diagonal the path
//     reaching furthest into the old text and, when a deletion and an
//     insertion reach the same point, the deletion's (jsdiff takes the
//     insertion's), never moves past either text's end, prunes no edge
//     diagonal, and follows every run of lines equal in both as far as
//     it goes; the first path to reach both ends is the script.
//   * The patch: "makefun-diff/1 old=N new=M hunks=H deleted=D
//     inserted=I", then each hunk "@ os ol ns nl" and one line per line
//     it covers ("=" kept, "-" deleted, "+" inserted); each run of
//     changes lists its deletions before its insertions and shows up to
//     3 kept lines before and after it, and two runs at most 6 kept
//     lines apart share a hunk. A line that ends its text with no
//     newline is written with one and followed by a line "%". Identical
//     texts are the first line alone.
//
// Where the speed comes from. makefun-diff 1.0.0 runs that same search
// while building a linked list of path objects, one object per edit and
// one per snake, and comparing lines as strings. This module runs the
// identical search — the same diagonals in the same order, the same
// deletion-wins tie-break, the same snakes, the same first path to
// reach both ends — but over flat integer arrays:
//
//   * every distinct line of the two texts is interned once to a small
//     integer, so a line comparison is one integer comparison;
//   * the search keeps, for each d, one Int32Array holding, per
//     diagonal, the old-lines count the furthest path reached after
//     its snake (-1 where no path exists); no object is built per step;
//   * the script is recovered by walking those arrays backwards from
//     the recorded first reaching (d, k), re-applying the forward
//     choice at each step, so the recovered runs are the search's own
//     runs, not a re-derived shortest path.
//
// Nothing is cached between cases: run() builds its interning map and
// its search arrays fresh for every input. The work is deterministic:
// no clock, no randomness, no network, no file is read. Two runs write
// the same bytes.

/** The patch's first word. */
const FORMAT = "makefun-diff/1";

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

const KEEP = "=";
const DELETE = "-";
const INSERT = "+";

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split("\n");
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + "\n");
  if (parts[last] !== "") lines.push(parts[last]);
  return lines;
}

/** Push a run onto a reversed run list, merging with its neighbour when the kind matches. */
function pushRev(rev, kind, count) {
  const last = rev[rev.length - 1];
  if (last !== undefined && last.kind === kind) last.count += count;
  else rev.push({ kind, count });
}

/**
 * The runs of the edit script of oldIds into newIds: [{ kind, count }],
 * in order — the same runs makefun-diff's search returns.
 *
 * Forward pass: for d = 0, 1, 2, ... and each diagonal k = x - y from
 * -d to d in steps of 2, the furthest point a path of d edits reaches
 * on k is one old line past the furthest (d-1)-point on diagonal k-1
 * (a deletion) or one new line past the furthest (d-1)-point on
 * diagonal k+1 (an insertion), whichever lies further into the old
 * text, and the deletion when both reach the same point; a move past
 * the end of either text is no candidate. From that point the path
 * keeps every line equal in both texts as far as it can. The first
 * path to reach the ends of both texts is the script.
 *
 * Vs[d] is an Int32Array of length 2d+1 holding, at index k+d, the
 * old-lines count the furthest d-edit path on diagonal k reached after
 * its snake, or -1 where no such path exists. Backtracking walks Vs
 * backwards from the recorded first reaching (d, k), re-applying the
 * forward choice at each step, so the runs it recovers are the search's
 * own runs.
 */
function editRuns(oldIds, newIds) {
  const oldLen = oldIds.length;
  const newLen = newIds.length;
  const Vs = [];
  // d = 0: the snake from the first lines on diagonal 0.
  const v0 = new Int32Array(1);
  let x = 0;
  while (x < oldLen && x < newLen && oldIds[x] === newIds[x]) x++;
  v0[0] = x;
  Vs.push(v0);
  if (x >= oldLen && x >= newLen) return x > 0 ? [{ kind: KEEP, count: x }] : [];

  let D = -1;
  let kFinal = 0;
  outer: for (let d = 1; d <= oldLen + newLen; d++) {
    const prev = Vs[d - 1];
    const prevLen = prev.length;
    const cur = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      const idx = k + d;
      const delIdx = k + d - 2; // prev[k - 1] sits at (k-1) + (d-1)
      const insIdx = k + d; // prev[k + 1] sits at (k+1) + (d-1)
      const xDel = delIdx >= 0 && delIdx < prevLen ? prev[delIdx] : -1;
      const xIns = insIdx >= 0 && insIdx < prevLen ? prev[insIdx] : -1;
      const canRemove = xDel >= 0 && xDel < oldLen;
      const canAdd = xIns >= 0 && xIns - (k + 1) < newLen;
      if (!canRemove && !canAdd) {
        cur[idx] = -1;
        continue;
      }
      // The candidate further into the old text, and the deletion when
      // both reach one point: deletion reaches xDel + 1, insertion xIns.
      let xx = canRemove && (!canAdd || xDel + 1 >= xIns) ? xDel + 1 : xIns;
      let y = xx - k;
      while (xx < oldLen && y < newLen && oldIds[xx] === newIds[y]) {
        xx++;
        y++;
      }
      cur[idx] = xx;
      if (xx >= oldLen && y >= newLen) {
        D = d;
        kFinal = k;
        Vs.push(cur);
        break outer;
      }
    }
    Vs.push(cur);
  }

  // Backtrack from (oldLen, newLen) at (D, kFinal).
  const rev = [];
  let cx = oldLen;
  let cy = newLen;
  for (let d = D; d >= 1; d--) {
    const prev = Vs[d - 1];
    const prevLen = prev.length;
    const k = cx - cy;
    const delIdx = k + d - 2;
    const insIdx = k + d;
    const xDel = delIdx >= 0 && delIdx < prevLen ? prev[delIdx] : -1;
    const xIns = insIdx >= 0 && insIdx < prevLen ? prev[insIdx] : -1;
    const canRemove = xDel >= 0 && xDel < oldLen;
    const canAdd = xIns >= 0 && xIns - (k + 1) < newLen;
    const isDel = canRemove && (!canAdd || xDel + 1 >= xIns);
    if (isDel) {
      const xEdit = xDel + 1;
      const snake = cx - xEdit;
      if (snake > 0) pushRev(rev, KEEP, snake);
      pushRev(rev, DELETE, 1);
      cx = xDel;
      cy = xDel - (k - 1);
    } else {
      const xEdit = xIns;
      const snake = cx - xEdit;
      if (snake > 0) pushRev(rev, KEEP, snake);
      pushRev(rev, INSERT, 1);
      cx = xIns;
      cy = xIns - (k + 1);
    }
  }
  // The d = 0 snake, from the first lines to where the backtrack stopped.
  if (cx > 0) pushRev(rev, KEEP, cx);
  rev.reverse();
  return rev;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith("\n") ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== "object" || typeof input.old !== "string" || typeof input.new !== "string") {
    throw new TypeError("makefun-diff: the input is { old, new }, two strings");
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const aMid = a.slice(prefix, n - suffix);
  const bMid = b.slice(prefix, m - suffix);
  // Intern the middle lines once, so the search compares integers.
  const intern = new Map();
  let nextId = 0;
  const oldIds = new Int32Array(aMid.length);
  for (let i = 0; i < aMid.length; i++) {
    let id = intern.get(aMid[i]);
    if (id === undefined) {
      id = nextId++;
      intern.set(aMid[i], id);
    }
    oldIds[i] = id;
  }
  const newIds = new Int32Array(bMid.length);
  for (let i = 0; i < bMid.length; i++) {
    let id = intern.get(bMid[i]);
    if (id === undefined) {
      id = nextId++;
      intern.set(bMid[i], id);
    }
    newIds[i] = id;
  }
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(oldIds, newIds));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join("");
}
