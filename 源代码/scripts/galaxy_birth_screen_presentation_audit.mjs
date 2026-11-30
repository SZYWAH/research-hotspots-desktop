import assert from "node:assert/strict";
import {
  GALAXY_BIRTH_BACKGROUND_CORE_GAIN,
  GALAXY_BIRTH_SCREEN_DPR_CAP,
  GALAXY_BIRTH_SCREEN_MIN_CORE_PHYSICAL_PX,
  GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS,
  GALAXY_BIRTH_SCREEN_NEAR_DIAMETER_CSS,
  resolveGalaxyBirthScreenPresentation,
  projectedGalaxyP90Diameter,
} from "../src/lib/galaxyBirthScreenPresentation.ts";

// Pure CPU audit. Run only after the memory/resource-safety gate is clear:
// node --experimental-strip-types scripts/galaxy_birth_screen_presentation_audit.mjs
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
const style = (paperId, galaxyDiameterCss, dpr = 1.25, secondary = false) =>
  resolveGalaxyBirthScreenPresentation({ paperId, galaxyDiameterCss, dpr, secondary });
const close = (actual, expected, message = "values agree", epsilon = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message}: ${actual} vs ${expected}`);
const ids = Array.from({ length: 4096 }, (_, index) => `paper-${index}-stable`);

check("screen-thresholds-and-background-core-only-gain", () => {
  assert.equal(GALAXY_BIRTH_BACKGROUND_CORE_GAIN, 1.25);
  assert.equal(GALAXY_BIRTH_SCREEN_DPR_CAP, 1.25);
  assert.equal(GALAXY_BIRTH_SCREEN_MIN_CORE_PHYSICAL_PX, 1.5);
  assert.equal(GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS, 48);
  assert.equal(GALAXY_BIRTH_SCREEN_NEAR_DIAMETER_CSS, 180);
});

check("far-near-bounds-and-stable-size-variation", () => {
  const farSizes = new Set();
  const nearSizes = new Set();
  for (const id of ids) {
    const far = style(id, 48);
    const near = style(id, 180);
    assert.ok(far.coreDiameterCss >= 1.2 && far.coreDiameterCss <= 1.6);
    assert.ok(near.coreDiameterCss >= 1.6 && near.coreDiameterCss <= 2.2);
    close(far.coreRadiusCss * 2, far.coreDiameterCss);
    close(near.coreRadiusCss * 2, near.coreDiameterCss);
    assert.deepEqual(style(id, 0), far);
    assert.deepEqual(style(id, 9999), near);
    farSizes.add(far.coreDiameterCss.toFixed(6));
    nearSizes.add(near.coreDiameterCss.toFixed(6));
  }
  assert.ok(farSizes.size > 1000 && nearSizes.size > 1000, "IDs produce actual size variation");
});

check("sample-arrival-order-and-additions-do-not-replace-appearance", () => {
  const input = Object.freeze({ paperId: "persistent-paper", galaxyDiameterCss: 92, dpr: 1.25, secondary: true });
  const before = JSON.stringify(input);
  const result = resolveGalaxyBirthScreenPresentation(input);
  assert.equal(JSON.stringify(input), before);
  const baseline = new Map(ids.slice(0, 64).map((id) => [id, style(id, 92)]));
  for (const id of ids.slice().reverse()) {
    if (baseline.has(id)) assert.deepEqual(style(id, 92), baseline.get(id));
  }
  assert.deepEqual(resolveGalaxyBirthScreenPresentation(input), result);
});

check("continuous-monotonic-size-and-halo-with-smooth-thresholds", () => {
  for (const id of ids.slice(0, 16)) {
    let previous = style(id, 0);
    for (let diameter = 0.25; diameter <= 240; diameter += 0.25) {
      const next = style(id, diameter);
      assert.ok(next.coreDiameterCss >= previous.coreDiameterCss);
      assert.ok(next.coreDiameterCss - previous.coreDiameterCss < 0.002);
      assert.ok(next.haloStrength >= previous.haloStrength);
      previous = next;
    }
    for (const threshold of [48, 180]) {
      close(style(id, threshold - 0.001).coreDiameterCss,
        style(id, threshold + 0.001).coreDiameterCss, "threshold has no size jump", 1e-8);
      close(style(id, threshold - 0.001).haloStrength,
        style(id, threshold + 0.001).haloStrength, "threshold has no halo jump", 1e-8);
    }
  }
});

check("physical-core-floor-respects-effective-dpr-without-raising-renderer-resolution", () => {
  for (const dpr of [0.75, 1, 1.1, 1.25, 1.5, 2]) {
    const effective = Math.min(dpr, 1.25);
    for (const id of ids.slice(0, 128)) {
      const far = style(id, 0, dpr);
      assert.ok(far.coreDiameterCss * effective >= 1.5 - 1e-12);
      if (dpr > 1.25) assert.deepEqual(far, style(id, 0, 1.25));
    }
  }
  for (const dpr of [0, -1, NaN, Infinity]) {
    assert.deepEqual(style("invalid-dpr", 0, dpr), style("invalid-dpr", 0, 1));
  }
  for (const diameter of [NaN, Infinity, -99]) {
    assert.deepEqual(style("invalid-diameter", diameter), style("invalid-diameter", 0));
  }
});

check("secondary-stars-keep-core-contrast-with-independent-final-halo-amplitude", () => {
  for (const diameter of [0, 48, 92, 180, 999]) {
    const primary = style("same-id", diameter);
    const secondary = style("same-id", diameter, 1.25, true);
    assert.equal(primary.coreGain, 1);
    assert.equal(primary.haloGain, 1);
    assert.equal(secondary.coreGain, 0.6);
    assert.equal(secondary.haloGain, 0.2);
    close(primary.coreDiameterCss, secondary.coreDiameterCss, "focus does not resize geometry");
    close(secondary.haloStrength, primary.haloStrength * 0.2);
  }
  close(style("halo", 48).haloStrength, 0.020);
  close(style("halo", 180).haloStrength, 0.040);
  close(style("halo", 48, 1.25, true).haloStrength, 0.004);
  close(style("halo", 180, 1.25, true).haloStrength, 0.008);
});

check("p90-measures-supplied-center-without-recentering-or-mutating-data", () => {
  const center = Object.freeze({ x: 10, y: 20 });
  const points = Object.freeze(Array.from({ length: 10 }, (_, index) =>
    Object.freeze({ x: center.x + index + 1, y: center.y })));
  const before = JSON.stringify(points);
  close(projectedGalaxyP90Diameter(points, center), 18);
  close(projectedGalaxyP90Diameter(points.slice().reverse(), center), 18);
  // If silently recentered on the sample centroid this would be much smaller.
  close(projectedGalaxyP90Diameter([{ x: 100, y: 0 }], { x: 0, y: 0 }), 200);
  assert.equal(JSON.stringify(points), before);
  const translated = points.map((point) => ({ x: point.x + 500, y: point.y - 37 }));
  close(projectedGalaxyP90Diameter(translated, { x: 510, y: -17 }), 18);
  const scaled = points.map((point) => ({ x: point.x * 2, y: point.y * 2 }));
  close(projectedGalaxyP90Diameter(scaled, { x: 20, y: 40 }), 36);
});

check("p90-ignores-invalid-projections-and-does-not-let-one-outlier-set-scale", () => {
  const points = Array.from({ length: 9 }, (_, index) => ({ x: index + 1, y: 0 }));
  const invalid = [{ x: NaN, y: 0 }, { x: 0, y: Infinity }];
  close(projectedGalaxyP90Diameter([...invalid, ...points, { x: 10000, y: 0 }], { x: 0, y: 0 }), 18);
  close(projectedGalaxyP90Diameter([{ x: 3, y: 4 }], { x: 0, y: 0 }), 10);
  assert.equal(projectedGalaxyP90Diameter([], { x: 0, y: 0 }), 0);
  assert.equal(projectedGalaxyP90Diameter(invalid, { x: 0, y: 0 }), 0);
  assert.equal(projectedGalaxyP90Diameter(points, { x: Infinity, y: 0 }), 0);
});

console.log(JSON.stringify({
  status: "PASS", checks,
  note: "Pure screen-style and projection arithmetic only. Subpixel rendering, GPU appearance and user visual acceptance remain UNVERIFIED.",
}, null, 2));
