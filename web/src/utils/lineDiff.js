// A small line-based diff used to render AI note corrections as removed
// (red) and added (green) lines. It is intentionally simple and operates on
// whole lines so the result stays readable for short study notes.

function splitLines(text) {
  return String(text ?? "").split("\n");
}

// lcs returns the indices (into a and b) of a longest common subsequence.
function lcs(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

// lineDiff compares two strings line by line and returns an ordered list of
// segments: { type: "same"|"removed"|"added", text }.
export function lineDiff(before, after) {
  const a = splitLines(before);
  const b = splitLines(after);
  const pairs = lcs(a, b);
  const segments = [];
  let i = 0;
  let j = 0;
  for (const [ai, bj] of pairs) {
    while (i < ai) segments.push({ type: "removed", text: a[i++] });
    while (j < bj) segments.push({ type: "added", text: b[j++] });
    segments.push({ type: "same", text: a[i] });
    i += 1;
    j += 1;
  }
  while (i < a.length) segments.push({ type: "removed", text: a[i++] });
  while (j < b.length) segments.push({ type: "added", text: b[j++] });
  return segments;
}

// trimBlankEdges removes identical leading/trailing blank lines so the diff
// stays compact when only the note's substance changed.
export function trimBlankEdges(segments) {
  const first = segments.findIndex((segment) => segment.text.trim() !== "");
  const last = segments.findLastIndex((segment) => segment.text.trim() !== "");
  if (first === -1) return [];
  return segments.slice(first, last + 1);
}
