import assert from "node:assert/strict";
import {
  GALAXY_BIRTH_SCREEN_DPR_CAP,
  GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS,
  GALAXY_BIRTH_SCREEN_NEAR_DIAMETER_CSS,
  resolveGalaxyBirthScreenPresentation,
} from "../src/lib/galaxyBirthScreenPresentation.ts";
import {
  GALAXY_BIRTH_DENSITY_SELECTION_MS,
  GALAXY_BIRTH_DENSITY_FADE_MS,
  advanceGalaxyBirthDensity,
  createGalaxyBirthDensityState,
} from "../src/lib/galaxyBirthDensity.ts";

// Pure CPU fixtures. Run sequentially after the resource-safety gate is clear:
// node --experimental-strip-types scripts/galaxy_birth_macro_clarity_audit.mjs
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
const close = (actual, expected, message = "values agree", epsilon = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message}: ${actual} vs ${expected}`);
const macro = { profile: "macro-crisp" };
const style = (paperId, galaxyDiameterCss, dpr = 1.25, secondary = false, profile = "macro-crisp") =>
  resolveGalaxyBirthScreenPresentation({ paperId, galaxyDiameterCss, dpr, secondary, profile });
const point = (paperId, x, y = 0, extra = {}) => ({
  paperId, x, y, inViewport: true, representative: false, previewMember: true,
  coreRadiusCss: 1, ...extra,
});
const entries = (map) => [...map].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
const selected = (state) => entries(state.members).filter(([, member]) => member.target === 1).map(([id]) => id);
const ids = Array.from({ length: 512 }, (_, index) => `macro-paper-${index}`);
const rank = (id) => {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash / 0xffffffff;
};

// Independent all-pairs oracle only for tiny test populations. It observes
// published weights rather than trusting the production grid's diagnostics.
function verifyOutput(state) {
  const samples = [...state.claritySamples.values()];
  let maximum = 0;
  let overlapCount = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const left = samples[i];
    const leftWeight = state.alphaByPaperId.get(left.paperId) ?? 0;
    if (leftWeight <= 0) continue;
    let sum = leftWeight;
    for (let j = 0; j < samples.length; j += 1) {
      if (i === j) continue;
      const right = samples[j];
      if (Math.hypot(left.x - right.x, left.y - right.y)
        >= Math.max(3, left.radius + right.radius + 0.8)) continue;
      const rightWeight = state.alphaByPaperId.get(right.paperId) ?? 0;
      sum += rightWeight;
      if (i < j && leftWeight > 0.01 && rightWeight > 0.01) overlapCount += 1;
    }
    assert.ok(sum <= 1 + 1e-12, `closed neighborhood exceeds unit weight: ${left.paperId}`);
    maximum = Math.max(maximum, sum);
  }
  close(state.maxConflictWeight, maximum, "diagnostic tracks actual emitted weight");
  assert.equal(state.overlapCount, overlapCount);
  assert.equal(state.visibleCount, [...state.alphaByPaperId.values()].filter((alpha) => alpha > 0.01).length);
  for (const alpha of state.alphaByPaperId.values()) assert.ok(Number.isFinite(alpha) && alpha >= 0 && alpha <= 1);
}

check("default-and-explicit-refined-keep-frozen-screen-values", () => {
  for (const id of ids.slice(0, 64)) {
    for (const galaxyDiameterCss of [0, 48, 92, 180, 999]) {
      for (const dpr of [1, 1.25, 2]) {
        const input = { paperId: id, galaxyDiameterCss, dpr, secondary: false };
        const progress = Math.max(0, Math.min(1, (galaxyDiameterCss - 48) / 132));
        const mix = progress * progress * (3 - 2 * progress);
        const unit = rank(id);
        const expectedCore = Math.max(1.2 + unit * 0.4 + (0.4 + unit * 0.2) * mix, 1.5 / Math.min(dpr, 1.25));
        const implicit = resolveGalaxyBirthScreenPresentation(input);
        const explicit = resolveGalaxyBirthScreenPresentation({ ...input, profile: "refined" });
        assert.deepEqual(implicit, explicit);
        close(implicit.coreDiameterCss, expectedCore, "legacy core formula");
        close(implicit.haloStrength, 0.020 + 0.020 * mix, "legacy halo formula");
      }
    }
  }
});

check("macro-core-bounds-id-variation-and-near-legacy-equivalence", () => {
  assert.equal(GALAXY_BIRTH_SCREEN_DPR_CAP, 1.25);
  assert.equal(GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS, 48);
  assert.equal(GALAXY_BIRTH_SCREEN_NEAR_DIAMETER_CSS, 180);
  const sizes = new Set();
  for (const id of ids) {
    for (const dpr of [1, 1.25, 2]) {
      const far = style(id, 48, dpr);
      const near = style(id, 180, dpr);
      assert.ok(far.coreDiameterCss >= 2 && far.coreDiameterCss <= 2.4);
      assert.ok(near.coreDiameterCss >= 1.6 && near.coreDiameterCss <= 2.2);
      assert.equal(far.haloStrength, 0);
      close(near.haloStrength, 0.040);
      close(far.coreRadiusCss * 2, far.coreDiameterCss);
      assert.deepEqual(style(id, 0, dpr), far);
      assert.deepEqual(style(id, 999, dpr), near);
      assert.deepEqual(near, style(id, 180, dpr, false, "refined"));
      if (dpr > 1.25) assert.deepEqual(far, style(id, 48, 1.25));
      sizes.add(far.coreDiameterCss.toFixed(8));
    }
  }
  assert.ok(sizes.size > 400, "stable IDs retain distinct, nonuniform core sizes");
});

check("macro-smooth-thresholds-secondary-gains-and-input-stability", () => {
  for (const id of ids.slice(0, 16)) {
    let previous = style(id, 0);
    for (let diameter = 0.5; diameter <= 240; diameter += 0.5) {
      const next = style(id, diameter);
      assert.ok(next.coreDiameterCss <= previous.coreDiameterCss);
      assert.ok(previous.coreDiameterCss - next.coreDiameterCss < 0.003);
      assert.ok(next.haloStrength >= previous.haloStrength);
      previous = next;
    }
    for (const threshold of [48, 180]) {
      close(style(id, threshold - 0.001).coreDiameterCss,
        style(id, threshold + 0.001).coreDiameterCss, "smooth core threshold", 1e-8);
      close(style(id, threshold - 0.001).haloStrength,
        style(id, threshold + 0.001).haloStrength, "smooth halo threshold", 1e-8);
    }
    for (const diameter of [0, 48, 92, 180]) {
      const primary = style(id, diameter);
      const secondary = style(id, diameter, 1.25, true);
      assert.equal(primary.coreGain, 1);
      assert.equal(secondary.coreGain, 0.60);
      assert.equal(secondary.haloGain, 0.20);
      close(primary.coreDiameterCss, secondary.coreDiameterCss);
      close(secondary.haloStrength, primary.haloStrength * 0.20);
    }
  }
  const input = Object.freeze({ paperId: "immutable", galaxyDiameterCss: 92, dpr: 1.25, secondary: false, ...macro });
  const before = JSON.stringify(input);
  const result = resolveGalaxyBirthScreenPresentation(input);
  ids.slice().reverse().forEach((id) => style(id, 92));
  assert.deepEqual(resolveGalaxyBirthScreenPresentation(input), result);
  assert.equal(JSON.stringify(input), before);
  for (const dpr of [0, -1, NaN, Infinity]) assert.deepEqual(style("invalid", 0, dpr), style("invalid", 0, 1));
});

check("explicit-refined-does-not-opt-legacy-density-into-clarity", () => {
  for (const options of [{}, { clarityPriority: false }, { clarityPriority: true },
    { allowFormal: true, limitRepresentatives: true }]) {
    const implicit = createGalaxyBirthDensityState("refined");
    const explicit = createGalaxyBirthDensityState("refined");
    for (let now = 0; now <= 600; now += 25) {
      const points = [point("a", 0), point("b", 2.8),
        point("rep", 0.1 + Math.floor(now / 100), 0, { representative: true }),
        point("formal", 10, 0, { previewMember: false })];
      advanceGalaxyBirthDensity(implicit, points, now, options);
      advanceGalaxyBirthDensity(explicit, points, now, { ...options, profile: "refined" });
      assert.deepEqual(explicit, implicit);
    }
  }
});

check("macro-spacing-honors-minimum-radius-sum-and-adjacent-buckets", () => {
  for (const [radius, spacing] of [[0, 3], [1, 3], [1.2, 3.2], [4, 8.8]]) {
    for (const [offset, expected] of [[-0.001, 1], [0, 2], [0.001, 2]]) {
      const state = createGalaxyBirthDensityState("spacing");
      advanceGalaxyBirthDensity(state, [point("left", 0, 0, { coreRadiusCss: radius }),
        point("right", spacing + offset, 0, { coreRadiusCss: radius })], 0, macro);
      assert.equal(state.selectedCount, expected, `radius ${radius}, offset ${offset}`);
      verifyOutput(state);
    }
  }
  const state = createGalaxyBirthDensityState("grid-boundary");
  advanceGalaxyBirthDensity(state, [point("left", 2.999), point("right", 3.001)], 0, macro);
  assert.equal(state.selectedCount, 1, "adjacent grid cells share the same minimum gap");
  assert.equal(state.overlapCount, 0);
  verifyOutput(state);
});

check("representatives-have-priority-without-spacing-exemption-or-id-replacement", () => {
  const points = Object.freeze([
    Object.freeze(point("preview", 0)),
    Object.freeze(point("rep-a", 0.2, 0, { representative: true, previewMember: false })),
    Object.freeze(point("rep-b", 0.3, 0, { representative: true, previewMember: false })),
    Object.freeze(point("far", 10)),
  ]);
  const before = JSON.stringify(points);
  const states = [points, points.slice().reverse()].map((order) => {
    const state = createGalaxyBirthDensityState("representatives");
    advanceGalaxyBirthDensity(state, order, 0, { ...macro, limitRepresentatives: false });
    assert.equal(state.selectedCount, 2);
    assert.equal(state.alphaByPaperId.get("preview"), 0);
    assert.equal(state.neighborRejectedCount, 2);
    assert.equal(selected(state).filter((id) => id.startsWith("rep-")).length, 1);
    verifyOutput(state);
    return state;
  });
  assert.deepEqual(entries(states[0].alphaByPaperId), entries(states[1].alphaByPaperId));
  assert.equal(JSON.stringify(points), before);
  const incumbent = ids.find((id) => ids.some((other) => rank(other) < rank(id) && rank(other) > rank(id) * 0.8));
  assert.ok(incumbent);
  const newcomer = ids.find((id) => rank(id) < rank(incumbent) && rank(id) > rank(incumbent) * 0.8);
  assert.ok(newcomer);
  const state = createGalaxyBirthDensityState("incumbent");
  advanceGalaxyBirthDensity(state, [point(incumbent, 0)], 0, macro);
  const member = state.members.get(incumbent);
  advanceGalaxyBirthDensity(state, [point(newcomer, 0.2), point(incumbent, 0)], 100, macro);
  assert.deepEqual(selected(state), [incumbent]);
  assert.equal(state.members.get(incumbent), member);
  assert.equal(state.alphaByPaperId.get(newcomer), 0);
  verifyOutput(state);
});

check("macro-reuses-100ms-selection-400ms-raw-fade-and-unit-conflict-budget", () => {
  assert.equal(GALAXY_BIRTH_DENSITY_SELECTION_MS, 100);
  assert.equal(GALAXY_BIRTH_DENSITY_FADE_MS, 400);
  const state = createGalaxyBirthDensityState("fade");
  const initial = [point("left", 0), point("right", 5.8)];
  const next = [...initial, point("center", 2.9, 0, { representative: true })];
  advanceGalaxyBirthDensity(state, initial, 0, macro);
  advanceGalaxyBirthDensity(state, next, 50, macro);
  assert.equal(state.lastSelectionMs, 0);
  assert.equal(state.members.has("center"), false);
  advanceGalaxyBirthDensity(state, next, 100, macro);
  close(state.members.get("center").alpha, 0.125);
  close(state.members.get("left").alpha, 0.875);
  assert.equal(state.overlapCount, 2, "actual fade overlap is reported");
  verifyOutput(state);
  for (let now = 150; now <= 500; now += 50) {
    advanceGalaxyBirthDensity(state, next, now, macro);
    verifyOutput(state);
  }
  assert.deepEqual(selected(state), ["center"]);
  assert.equal(state.alphaByPaperId.get("center"), 1);
  assert.equal(state.alphaByPaperId.get("left"), 0);
  assert.equal(state.alphaByPaperId.get("right"), 0);
  assert.equal(state.overlapCount, 0);
});

check("profile-switch-and-camera-projection-apply-current-spacing-before-next-selection", () => {
  const state = createGalaxyBirthDensityState("switch");
  const points = [point("a", 0), point("b", 2.8)];
  advanceGalaxyBirthDensity(state, points, 0, { clarityPriority: true });
  assert.equal(state.selectedCount, 2, "old refined spacing remains 2.6 CSS px");
  const member = state.members.get("a");
  advanceGalaxyBirthDensity(state, points, 50, macro);
  assert.equal(state.lastSelectionMs, 0);
  assert.equal(state.selectedCount, 2, "profile switch preserves selection cadence");
  close(state.alphaByPaperId.get("a"), 0.5);
  close(state.alphaByPaperId.get("b"), 0.5);
  assert.equal(state.members.get("a"), member);
  verifyOutput(state);
  advanceGalaxyBirthDensity(state, [], 75, macro);
  verifyOutput(state);
  const moved = [point("a", 0), point("b", 1)];
  for (let now = 100; now <= 550; now += 25) {
    advanceGalaxyBirthDensity(state, moved, now, macro);
    verifyOutput(state);
  }
  assert.equal(state.selectedCount, 1);
  assert.equal(state.visibleCount, 1);
  assert.equal(state.overlapCount, 0);
});

console.log(JSON.stringify({
  status: "PASS", checks,
  note: "Pure screen-style and bounded density fixtures only. GPU appearance, native operation and user visual acceptance remain UNVERIFIED.",
}, null, 2));
