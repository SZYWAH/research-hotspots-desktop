import assert from "node:assert/strict";
import {
  advanceGalaxyBirthDensity,
  createGalaxyBirthDensityState,
  GALAXY_BIRTH_DENSITY_SELECTION_MS,
  GALAXY_BIRTH_DENSITY_FADE_MS,
} from "../src/lib/galaxyBirthDensity.ts";

// Pure CPU, synthetic fixtures only. Run after the resource-safety gate reopens:
// node --experimental-strip-types scripts/galaxy_birth_clarity_density_audit.mjs
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
const clarity = { clarityPriority: true };
const point = (paperId, x, y = 0, extra = {}) => ({
  paperId, x, y, inViewport: true, representative: false, previewMember: true,
  coreRadiusCss: 1, ...extra,
});
const entries = (map) => [...map].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
const selectedIds = (state) => entries(state.members).filter(([, member]) => member.target === 1).map(([id]) => id);
const close = (actual, expected, message = "values agree") =>
  assert.ok(Math.abs(actual - expected) <= 1e-12, `${message}: ${actual} vs ${expected}`);
const rank = (id) => {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash / 0xffffffff;
};

// Frozen pre-clarity algorithm: compare defaults numerically through time, not
// just a source-string assertion or a second call to the new branch.
function legacyReference() {
  const state = { members: new Map(), alphaByPaperId: new Map(),
    lastSelectionMs: -Infinity, lastAdvancedMs: 0, selectedCount: 0, visibleCount: 0 };
  return (points, nowMs, options = {}) => {
    const dt = Math.max(0, Math.min(64, nowMs - state.lastAdvancedMs));
    const cellPx = Math.max(1, options.cellPx ?? 2.5);
    if (options.immediate || nowMs - state.lastSelectionMs >= 100) {
      const winners = new Map();
      const selected = new Set();
      for (const candidate of points) {
        let member = state.members.get(candidate.paperId);
        if (!member) {
          member = { rank: rank(candidate.paperId), alpha: candidate.previewMember ? 1 : 0, target: 0 };
          state.members.set(candidate.paperId, member);
        }
        if (!candidate.inViewport || !Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) continue;
        if (!candidate.previewMember && !candidate.representative && !options.allowFormal) continue;
        if (candidate.representative && !options.limitRepresentatives) {
          selected.add(candidate.paperId);
          continue;
        }
        const key = `${Math.floor(candidate.x / cellPx)},${Math.floor(candidate.y / cellPx)}`;
        const score = (member.rank + (options.limitRepresentatives && !candidate.representative ? 2 : 0))
          * (member.target > 0 ? 0.8 : 1);
        const previous = winners.get(key);
        if (!previous || (candidate.previewMember && !previous.preview)
          || (candidate.previewMember === previous.preview && score < previous.score)) {
          winners.set(key, { id: candidate.paperId, score, preview: candidate.previewMember });
        }
      }
      for (const winner of winners.values()) selected.add(winner.id);
      for (const [id, member] of state.members) member.target = selected.has(id) ? 1 : 0;
      state.selectedCount = selected.size;
      state.lastSelectionMs = nowMs;
    }
    let visibleCount = 0;
    const step = dt / 400;
    for (const [id, member] of state.members) {
      member.alpha = options.immediate ? member.target
        : member.target > member.alpha ? Math.min(member.target, member.alpha + step)
          : Math.max(member.target, member.alpha - step);
      state.alphaByPaperId.set(id, member.alpha);
      if (member.alpha > 0.01) visibleCount += 1;
    }
    state.visibleCount = visibleCount;
    state.lastAdvancedMs = nowMs;
    return state;
  };
}

// Independent all-pairs oracle is deliberately limited to these tiny fixtures.
// Production uses spatial buckets; the oracle checks actual published weights.
function verifyOutputNeighborhoods(state) {
  const samples = [...state.claritySamples.values()];
  let maximum = 0;
  let overlaps = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const left = samples[i];
    const leftWeight = state.alphaByPaperId.get(left.paperId) ?? 0;
    if (leftWeight <= 0) continue;
    let sum = leftWeight;
    for (let j = 0; j < samples.length; j += 1) {
      if (i === j) continue;
      const right = samples[j];
      const rightWeight = state.alphaByPaperId.get(right.paperId) ?? 0;
      if (Math.hypot(left.x - right.x, left.y - right.y) >= Math.max(2.6, left.radius + right.radius + 0.6)) continue;
      sum += rightWeight;
      if (j > i && leftWeight > 0.01 && rightWeight > 0.01) overlaps += 1;
    }
    maximum = Math.max(maximum, sum);
    assert.ok(sum <= 1 + 1e-12, `actual neighborhood exceeds unit weight at ${left.paperId}: ${sum}`);
  }
  close(state.maxConflictWeight, maximum, "reported maximum uses actual output");
  assert.equal(state.overlapCount, overlaps);
  assert.equal(state.visibleCount, [...state.alphaByPaperId.values()].filter((alpha) => alpha > 0.01).length);
  for (const alpha of state.alphaByPaperId.values()) assert.ok(Number.isFinite(alpha) && alpha >= 0 && alpha <= 1);
}

check("legacy-default-and-explicit-false-match-frozen-reference", () => {
  for (const options of [{}, { clarityPriority: false }, { cellPx: 3, limitRepresentatives: true },
    { allowFormal: true }, { immediate: true, limitRepresentatives: true }]) {
    const current = createGalaxyBirthDensityState("legacy");
    const reference = legacyReference();
    for (let now = 0; now <= 800; now += 25) {
      const phase = Math.floor(now / 150);
      const points = [point("a", 1 + phase * 0.23), point("b", 1.9),
        point("representative", 1.8, 0, { representative: true, previewMember: false }),
        point("formal", 10, 0, { previewMember: false }),
        point("edge", 16, 0, { inViewport: phase % 2 === 0 }), point("invalid", NaN)];
      advanceGalaxyBirthDensity(current, points, now, options);
      const expected = reference(points, now, options);
      assert.deepEqual(entries(current.alphaByPaperId), entries(expected.alphaByPaperId));
      assert.deepEqual(entries(current.members), entries(expected.members));
      assert.equal(current.selectedCount, expected.selectedCount);
      assert.equal(current.visibleCount, expected.visibleCount);
      assert.equal(current.lastSelectionMs, expected.lastSelectionMs);
      assert.equal(current.lastAdvancedMs, expected.lastAdvancedMs);
      assert.equal(current.initialized, false);
    }
  }
});

check("first-selection-resolves-cross-cell-conflicts-without-initial-flash", () => {
  const points = Object.freeze([
    Object.freeze(point("preview", 2.59)),
    Object.freeze(point("representative", 2.61, 0, { representative: true, previewMember: false })),
    Object.freeze(point("far", 20)),
  ]);
  const state = createGalaxyBirthDensityState("initial");
  const before = JSON.stringify(points);
  advanceGalaxyBirthDensity(state, points, 0, clarity);
  assert.deepEqual(selectedIds(state), ["far", "representative"]);
  assert.equal(state.alphaByPaperId.get("preview"), 0);
  assert.equal(state.alphaByPaperId.get("representative"), 1);
  assert.equal(state.neighborRejectedCount, 1);
  assert.equal(state.initialized, true);
  assert.equal(state.overlapCount, 0);
  assert.equal(JSON.stringify(points), before, "input positions and identities stay untouched");
  verifyOutputNeighborhoods(state);
});

check("representatives-compete-and-priority-is-input-order-independent", () => {
  const points = [point("rep-z", 0, 0, { representative: true }),
    point("rep-a", 0.1, 0, { representative: true }),
    point("preview", 20), point("formal", 20.1, 0, { previewMember: false }),
    point("normal", 40), point("formal-rep", 40.1, 0, { representative: true, previewMember: false })];
  const orders = [points, points.slice().reverse(), [...points.slice(2), ...points.slice(0, 2)]];
  const states = orders.map((order) => {
    const state = createGalaxyBirthDensityState("ordering");
    advanceGalaxyBirthDensity(state, order, 0, { ...clarity, allowFormal: true, limitRepresentatives: false });
    return state;
  });
  for (const state of states) {
    assert.equal(state.selectedCount, 3);
    assert.equal(selectedIds(state).filter((id) => id.startsWith("rep-")).length, 1);
    assert.ok(selectedIds(state).includes("preview"), "preview beats ordinary formal within its tier");
    assert.ok(selectedIds(state).includes("formal-rep"), "representative priority precedes preview");
    assert.deepEqual(entries(state.alphaByPaperId), entries(states[0].alphaByPaperId));
    verifyOutputNeighborhoods(state);
  }
});

check("core-radii-expand-neighbor-search-and-minimum-gap-remains-2_6-css", () => {
  const state = createGalaxyBirthDensityState("radii");
  advanceGalaxyBirthDensity(state, [
    point("large", 4.29, 0, { coreRadiusCss: 4, representative: true }),
    point("across-two-cells", 11.84, 0, { coreRadiusCss: 3 }),
    point("tiny-a", 30, 0, { coreRadiusCss: 0 }),
    point("tiny-b", 32.59, 0, { coreRadiusCss: 0 }),
    point("invalid", Infinity), point("offscreen", 50, 0, { inViewport: false }),
    point("fallback-radius", 60, 0, { coreRadiusCss: NaN }),
  ], 0, clarity);
  assert.equal(state.selectedCount, 3);
  assert.equal(state.alphaByPaperId.get("across-two-cells"), 0);
  assert.equal(state.neighborRejectedCount, 2);
  assert.equal(state.alphaByPaperId.get("invalid"), 0);
  assert.equal(state.alphaByPaperId.get("offscreen"), 0);
  verifyOutputNeighborhoods(state);
  const exactBoundary = createGalaxyBirthDensityState("boundary");
  advanceGalaxyBirthDensity(exactBoundary, [point("a", 0), point("b", 2.6)], 0, clarity);
  assert.equal(exactBoundary.selectedCount, 2, "points at the exact minimum gap may coexist");
});

check("incumbent-advantage-persists-with-stable-paper-identities", () => {
  const ids = Array.from({ length: 64 }, (_, index) => `stable-${index}`);
  const incumbent = ids.find((id) => ids.some((other) => rank(other) < rank(id) && rank(other) > rank(id) * 0.8));
  assert.ok(incumbent);
  const newcomer = ids.find((id) => rank(id) < rank(incumbent) && rank(id) > rank(incumbent) * 0.8);
  const state = createGalaxyBirthDensityState("incumbent");
  advanceGalaxyBirthDensity(state, [point(incumbent, 0)], 0, clarity);
  const identity = state.members.get(incumbent);
  advanceGalaxyBirthDensity(state, [], 50, clarity);
  advanceGalaxyBirthDensity(state, [point(newcomer, 0.2), point(incumbent, 0)], 100, clarity);
  assert.deepEqual(selectedIds(state), [incumbent]);
  assert.equal(state.members.get(incumbent), identity);
  assert.equal(state.alphaByPaperId.get(newcomer), 0, "a newly rejected preview never flashes");
  verifyOutputNeighborhoods(state);
});

check("100ms-selection-400ms-raw-fade-and-actual-overlap-normalization", () => {
  assert.equal(GALAXY_BIRTH_DENSITY_SELECTION_MS, 100);
  assert.equal(GALAXY_BIRTH_DENSITY_FADE_MS, 400);
  const state = createGalaxyBirthDensityState("crossfade");
  const oldPoints = [point("left", 0), point("right", 5)];
  const nextPoints = [...oldPoints, point("new-center", 2.5, 0, { representative: true })];
  advanceGalaxyBirthDensity(state, oldPoints, 0, clarity);
  advanceGalaxyBirthDensity(state, nextPoints, 50, clarity);
  assert.equal(state.lastSelectionMs, 0);
  assert.equal(state.members.has("new-center"), false, "not selected before the 100 ms interval");
  advanceGalaxyBirthDensity(state, nextPoints, 100, clarity);
  close(state.members.get("new-center").alpha, 0.125, "new members fade from zero");
  close(state.members.get("left").alpha, 0.875, "outgoing raw fade is preserved");
  assert.equal(state.overlapCount, 2, "fade overlap is reported, not falsely called absent");
  assert.ok(state.alphaByPaperId.get("left") < state.members.get("left").alpha);
  verifyOutputNeighborhoods(state);
  for (let now = 150; now <= 500; now += 50) {
    advanceGalaxyBirthDensity(state, nextPoints, now, clarity);
    verifyOutputNeighborhoods(state);
  }
  assert.equal(state.alphaByPaperId.get("new-center"), 1);
  assert.equal(state.alphaByPaperId.get("left"), 0);
  assert.equal(state.alphaByPaperId.get("right"), 0);
  assert.equal(state.overlapCount, 0);
  assert.equal(state.lastAdvancedMs, 500, "the caller still owns the unchanged clock");
});

check("fresh-projection-normalizes-between-selections-without-repicking", () => {
  const state = createGalaxyBirthDensityState("camera-between-selections");
  advanceGalaxyBirthDensity(state, [point("a", 0), point("b", 5)], 0, clarity);
  advanceGalaxyBirthDensity(state, [point("a", 0), point("b", 1)], 50, clarity);
  assert.equal(state.lastSelectionMs, 0);
  assert.equal(state.selectedCount, 2, "camera motion does not run the chooser early");
  close(state.members.get("a").alpha, 1);
  close(state.members.get("b").alpha, 1);
  close(state.alphaByPaperId.get("a"), 0.5);
  close(state.alphaByPaperId.get("b"), 0.5);
  assert.equal(state.overlapCount, 1);
  verifyOutputNeighborhoods(state);
});

check("rapid-camera-density-changes-have-bounded-actual-output-and-settle", () => {
  const state = createGalaxyBirthDensityState("rapid-camera");
  let finalPoints = [];
  for (let now = 0; now <= 1_200; now += 25) {
    const phase = Math.floor(now / 100);
    finalPoints = Array.from({ length: 9 }, (_, index) => point(`camera-${index}`,
      index * (phase % 2 ? 1.25 : 4.5) + (phase % 3) * 0.25,
      (index % 2) * 0.4, { representative: index === phase % 9, coreRadiusCss: 0.6 + (index % 3) * 0.35 }));
    advanceGalaxyBirthDensity(state, finalPoints, now, clarity);
    verifyOutputNeighborhoods(state);
  }
  for (let now = 1_225; now <= 1_700; now += 25) {
    advanceGalaxyBirthDensity(state, finalPoints, now, clarity);
    verifyOutputNeighborhoods(state);
  }
  assert.equal(state.overlapCount, 0);
  assert.equal(state.visibleCount, state.selectedCount);
  for (const alpha of state.alphaByPaperId.values()) assert.ok(alpha === 0 || alpha === 1);
  const ids = [...state.members.keys()].sort();
  assert.deepEqual(ids, Array.from({ length: 9 }, (_, index) => `camera-${index}`).sort());
});

console.log(JSON.stringify({ status: "PASS", checks, note: "Pure density logic only; GPU/subpixel appearance remains UNVERIFIED." }, null, 2));
