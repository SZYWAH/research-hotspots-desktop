import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const source = await readFile("src/components/App17GalaxyCanvas.tsx", "utf8");

function functionSource(name) {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `missing ${name}`);
  const bodyStart = source.indexOf("{", start);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated ${name}`);
}

function displayHotspotLayerSource() {
  return functionSource("createHotspotLayer")
    .replace("  const crossfadeMasks = new Float32Array(count);\n", "")
    .replace("  const sphereBlends = new Float32Array(count);\n", "")
    .replace("  const hotspotIds = hotspots.map((hotspot) => hotspot.id);\n", "")
    .replace(
      [
        "  const crossfadeMaskAttribute = new THREE.BufferAttribute(crossfadeMasks, 1);",
        '  geometry.setAttribute("crossfadeMask", crossfadeMaskAttribute);',
        "",
      ].join("\n"),
      "",
    )
    .replace(
      [
        "  const sphereBlendAttribute = new THREE.BufferAttribute(sphereBlends, 1);",
        '  geometry.setAttribute("sphereBlend", sphereBlendAttribute);',
        "",
      ].join("\n"),
      "",
    )
    .replace(
      [
        '    setTheoryFarTransitionModes: (modeByTopic: Map<string, "retreat" | "crossfade">) => {',
        "      for (let index = 0; index < crossfadeMasks.length; index += 1) {",
        '        crossfadeMasks[index] = modeByTopic.get(topicKeys[index]) === "crossfade" ? 1 : 0;',
        "      }",
        "      crossfadeMaskAttribute.needsUpdate = true;",
        "    },",
      ].join("\n"),
      "",
    )
    .replace(
      [
        "    setViewportHeight: (viewportHeight: number) => {",
        "      materials.forEach((material) => {",
        "        material.uniforms.uViewportHeight.value = Math.max(1, viewportHeight);",
        "      });",
        "    },",
      ].join("\n"),
      "",
    )
    .replace(
      /    setResolvedSphereBlends: \(blendById: ReadonlyMap<string, number>\) => \{[\s\S]*?^    \},\r?\n/m,
      "",
    );
}

const expected = {
  // Synchronized to the pre-8-R0 c19f575 Stage 7 implementation. The R0
  // bridge must continue to leave the ordinary particle layer untouched.
  createSystemPaperLayer: "b9af940faef367da7c6648f91bacb48f3101da2052a34d0be32e064a5eb06149",
  createRepresentativeEnergyProfile: "788952322d7bd39a265de1d5b76ec24ebd384e43c64bb5601e9591dca8ec5b05",
  createEnvironmentStarLayer: "adac17bf6579840c85472102b2215a9e348eac86c30d71f0970cb49e679f4f88",
};
function legacyEnvironmentSource() {
  // Strip only the explicit opt-in presentation branches; the original default-branch
  // hash remains frozen at c19f575, rather than blessing a new legacy hash.
  return functionSource("createEnvironmentStarLayer")
    .replace(", deepSpaceReview = false", "")
    .replace(/    if \(deepSpaceReview\) \{\n      \/\/ A sparse,[\s\S]*?^    \}\n/m, "")
    .replace("      uDeepSpaceReview: { value: deepSpaceReview ? 1 : 0 },\n", "")
    .replace("      uniform float uDeepSpaceReview;\n", "")
    .replace("      uReviewCoreGain: { value: 1 },\n", "")
    .replace("      uniform float uReviewCoreGain;\n", "")
    .replace("        vCoreStrength = coreStrength * uReviewCoreGain;", "        vCoreStrength = coreStrength;")
    .replace(/    setReviewCoreGain: \(gain: number\) => \{\n      material.uniforms.uReviewCoreGain.value = deepSpaceReview \? gain : 1;\n    \},\n/, "")
    .replace("      uReviewCrispCore: { value: 0 },\n", "")
    .replaceAll("      varying float vCarrierCss;\n", "")
    .replace("        vCarrierCss = gl_PointSize / uPixelRatio;\n", "")
    // Only the fragment shader's added pixel-ratio uniform is removed. The
    // original vertex uniform and original point-size formula remain hashed.
    .replace("      uniform float uPixelRatio;\n      uniform float uReviewCrispCore;\n", "")
    .replace(/      float reviewDisk\(vec2 p, float radius\) \{\n[\s\S]*?^      \}\n/m, "")
    // Removing the opt-in override leaves the original Gaussian declaration
    // intact, so changes to its exponent or strength still fail the old hash.
    .replace(/        if \(uReviewCrispCore > 0\.5\) \{\n[\s\S]*?^        \}\n/m, "")
    .replace(/    setReviewCrispCore: \(enabled: boolean\) => \{\n      material.uniforms.uReviewCrispCore.value = deepSpaceReview && enabled \? 1 : 0;\n    \},\n/, "")
    .replace(/        \/\/ Distant world-space sky[\s\S]*?^        \}\n/m, "")
    .replace(/  if \(deepSpaceReview\) \{\n    object.raycast[\s\S]*?^  \}\n/m, "");
}
for (const [name, hash] of Object.entries(expected)) {
  const actual = createHash("sha256").update(name === "createEnvironmentStarLayer"
    ? legacyEnvironmentSource() : functionSource(name)).digest("hex");
  assert.equal(actual, hash, `${name} visual implementation changed`);
}
const environmentSource = functionSource("createEnvironmentStarLayer");
assert(environmentSource.includes("deepSpaceReview = false"), "environment review mode must remain opt-in");
assert(environmentSource.includes("uReviewCrispCore: { value: 0 }"), "crisp environment cores must start disabled");
const crispSetter = environmentSource.match(/setReviewCrispCore:\s*\(enabled: boolean\)\s*=>\s*\{\s*material\.uniforms\.uReviewCrispCore\.value\s*=\s*([^;]+);\s*\}/);
assert(crispSetter, "missing guarded environment crisp-core setter");
const crispEnabled = new Function("deepSpaceReview", "enabled", `return (${crispSetter[1]});`);
for (const review of [false, true]) for (const enabled of [false, true]) {
  assert.equal(crispEnabled(review, enabled), review && enabled ? 1 : 0,
    "only an explicitly enabled deep-space review may override the legacy Gaussian core");
}
// The user authorized reusing the frozen style for exact committed results,
// not enabling review fixtures, ordinary snapshots or live art animation.
assert.match(source, /const birthStaticGate = birthResultBrowser \|\| \(import\.meta\.env\.DEV && birthReviewArtDirection\?\.gate === "static-A"\);/,
  "static presentation requires the committed-result opt-in or a DEV review gate");
const resultGate = source.match(/const birthResultBrowser = Boolean\(([\s\S]*?)\);/);
assert(resultGate, "missing exact committed-result gate");
const resultEnabled = new Function("resultPresentation", "presentationMode", "birthMountMode", "payload", "birthVisualState",
  `return Boolean(${resultGate[1]});`);
const resultPayload = { ready: true, snapshotId: "current" };
const resultVisual = { status: "committed", temporary: false };
const resultPresentation = { payload: resultPayload, visual: resultVisual, snapshotId: "current" };
assert.equal(resultEnabled(resultPresentation, "birth-observer", "hydrate-latest", resultPayload, resultVisual), true);
for (const args of [
  [undefined, "birth-observer", "hydrate-latest", resultPayload, resultVisual],
  [resultPresentation, "snapshot", "hydrate-latest", resultPayload, resultVisual],
  [resultPresentation, "birth-observer", "live-run", resultPayload, resultVisual],
  [{ ...resultPresentation, snapshotId: "old" }, "birth-observer", "hydrate-latest", resultPayload, resultVisual],
  [resultPresentation, "birth-observer", "hydrate-latest", { ...resultPayload }, resultVisual],
  [resultPresentation, "birth-observer", "hydrate-latest", resultPayload, { ...resultVisual }],
]) assert.equal(resultEnabled(...args), false, "unrelated views cannot acquire result-only styling");
for (const visual of [{ status: "running", temporary: true }, { status: "failed", temporary: false },
  { status: "committed", temporary: true }]) {
  assert.equal(resultEnabled({ ...resultPresentation, visual }, "birth-observer", "hydrate-latest", resultPayload, visual), false);
}
const unavailablePayload = { ...resultPayload, ready: false };
assert.equal(resultEnabled({ ...resultPresentation, payload: unavailablePayload }, "birth-observer", "hydrate-latest",
  unavailablePayload, resultVisual), false);
assert(source.includes("createEnvironmentStarLayer(currentPixelRatio, birthStaticGate)"),
  "environment presentation must derive from the explicit static gate");
assert.equal(
  createHash("sha256").update(displayHotspotLayerSource().replace(/\s+/g, "")).digest("hex"),
  // R2 adds dynamic-birth-only buffer updates plus a restrained normal-blend
  // proto-star branch while retaining the formal snapshot constants below.
  "ca2b43fbf3cf910437157c232c58d286e435e1c07e9b80ee9fd05d0ecc4ec94a",
  "createHotspotLayer display implementation changed",
);
assert(source.includes("const APP17_SYSTEM_INNER_ORBIT_PERIOD_SECONDS = 90;"));
assert(source.includes("const APP17_SYSTEM_OUTER_ORBIT_PERIOD_SECONDS = 210;"));
assert(source.includes("const APP17_SYSTEM_PAPER_BASE_ALPHA = 0.65;"));
assert(source.includes("const APP17_SYSTEM_PAPER_MINIMUM_SIZE = 2.5;"));
assert(source.includes("const APP17_SYSTEM_PAPER_MAXIMUM_SIZE = 3.9;"));
assert(source.includes("const APP17_SYSTEM_PAPER_DEPTH_BRIGHTNESS_FLOOR = 0.82;"));
assert(source.includes("const APP17_SYSTEM_PAPER_DEPTH_SIZE_FLOOR = 0.9;"));
assert(source.includes("float stableCore = (")
  && source.includes('${agentTheorySystem ? "0.34" : "0.28"}'),
"ordinary/agent stable-core radii changed");
assert(source.includes("const APP17_FAR_ROTATION_RADIANS_PER_SECOND = THREE.MathUtils.degToRad(0.045);"));
assert(source.includes("resources.representativePapers.forEach((paper) => {"));
assert(source.includes("uOverviewFarBlend"), "theory overview distance LOD is missing");
assert(source.includes("mix(1.0, 0.62, uOverviewFarBlend)"), "paper far-size LOD changed");
assert(source.includes("mix(1.0, 0.45, uOverviewFarBlend)"), "hotspot halo/ray far LOD changed");
const paperMaterialSource = functionSource("createPaperMaterial");
const hotspotMaterialSource = functionSource("createHotspotPointSourceMaterial");
assert(
  paperMaterialSource.includes(
    `: \`mix(1.0, \${APP17_FAR_SCENE_SCALE.toFixed(1)}, uExplorationProgress)\``,
  ),
  "display paper retreat behavior changed",
);
assert(
  paperMaterialSource.includes(
    `: \`mix(1.0, \${APP17_FAR_PAPER_OPACITY.toFixed(2)}, isolationProgress)\``,
  ),
  "display paper opacity behavior changed",
);
assert(
  hotspotMaterialSource.includes(
    `: \`mix(1.0, \${APP17_FAR_SCENE_SCALE.toFixed(1)}, uExplorationProgress)\``,
  ),
  "display hotspot retreat behavior changed",
);
assert(
  hotspotMaterialSource.includes('? "0.80, 1.0"')
    && hotspotMaterialSource.includes(': "0.76, 1.0"')
    && hotspotMaterialSource.includes(': "0.32, 0.76"'),
  "display selected hotspot handoff changed",
);
assert(
  hotspotMaterialSource.includes(
    `: \`mix(1.0, \${APP17_FAR_HOTSPOT_CORE_OPACITY.toFixed(2)}, isolationProgress)\``,
  ),
  "display hotspot opacity behavior changed",
);

console.log(JSON.stringify({
  pass: true,
  preserved: [
    "ordinary-paper stable core and non-temporal visibility",
    "representative energy profile and orbit update",
    "environment star twinkle",
    "distant hotspot material and slow rotation",
  ],
}, null, 2));
