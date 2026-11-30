import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import ts from "typescript";
import * as THREE from "three";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { createGalaxyBirthArtisticLayout, mapGalaxyBirthArtisticPaperPosition } from "../src/lib/galaxyBirthArtisticLayout.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import { createGalaxyBirthCanvasRegistry, readGalaxyBirthCanvasFrame, setGalaxyBirthPaperDensity } from "../src/lib/galaxyBirthCanvasState.ts";
import { createGalaxyBirthDensityState, advanceGalaxyBirthDensity } from "../src/lib/galaxyBirthDensity.ts";
import { resolveGalaxyBirthScreenPresentation } from "../src/lib/galaxyBirthScreenPresentation.ts";

const source = readFileSync("src/components/App17GalaxyCanvas.tsx", "utf8");
const review = readFileSync("src/components/GalaxyBirthArtReview.tsx", "utf8");
const syntax = ts.createSourceFile("canvas.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const materialNode = syntax.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "createPaperMaterial");
assert(materialNode);
const body = materialNode.getText(syntax);
const constants = [...new Set(body.match(/\bAPP\d+_[A-Z_]+\b/g))];
const values = constants.map((name) => {
  const match = source.match(new RegExp(`const ${name} = ([0-9.]+);`));
  assert(match, name); return Number(match[1]);
});
const compiled = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const createMaterial = new Function("THREE", ...constants, `${compiled}\nreturn createPaperMaterial;`)(THREE, ...values);
for (const dpr of [1, 1.25]) {
  const legacy = createMaterial(dpr, "app15", "analysis", "core", true);
  const explicitLegacy = createMaterial(dpr, "app15", "analysis", "core", true, false);
  const clarity = createMaterial(dpr, "app15", "analysis", "core", true, true);
  assert.equal(legacy.vertexShader, explicitLegacy.vertexShader);
  assert.equal(legacy.fragmentShader, explicitLegacy.fragmentShader);
  assert(!legacy.vertexShader.includes("birthScreenStyle"));
  assert(!legacy.fragmentShader.includes("clarityCoverage"));
  assert(clarity.vertexShader.includes("vCssSize = birthVelocity.x"));
  assert(clarity.vertexShader.includes("if (uBirthClarityEnabled > 0.5) vBirthTrailStrength = 0.0"));
  const attributes = (shader) => [...shader.matchAll(/attribute\s+\w+\s+(\w+)\s*;/g)].map(m=>m[1]);
  assert.deepEqual(attributes(clarity.vertexShader),attributes(legacy.vertexShader),
    "static clarity must reuse the velocity carrier, not exceed the existing vertex attribute budget");
  assert(!source.includes('geometry.setAttribute("birthScreenStyle"'));
  assert(clarity.fragmentShader.includes("sharpCore = clarityCoverage(pointCss, coreRadius)"));
  assert(clarity.fragmentShader.includes("* coreGain + compactHalo + tail"));
  assert.equal(clarity.blending, THREE.NormalBlending);
  assert.equal(clarity.uniforms.uPixelRatio.value, dpr);
  for (const material of [legacy, explicitLegacy, clarity]) material.dispose();
}

// CPU reference of the emitted four-tap coverage. Not a GPU/image-quality claim.
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t*t*(3-2*t); };
const coverage = (x, y, r, dpr) => {
  const tap = 0.25/dpr; const edge = 0.18/dpr;
  return [[tap,tap],[-tap,tap],[tap,-tap],[-tap,-tap]]
    .reduce((sum, [dx,dy]) => sum + 1-smooth(r-edge, r+edge, Math.hypot(x+dx,y+dy)), 0)/4;
};
const subpixel = [];
for (const dpr of [1, 1.25]) {
  const r = resolveGalaxyBirthScreenPresentation({ paperId:"paper-subpixel", galaxyDiameterCss:24, dpr, secondary:false }).coreRadiusCss;
  const samples = [];
  for (const sx of [0, .25, .5]) for (const sy of [0, .25, .5]) {
    let peak = 0; let energy = 0;
    for (let x=-4;x<=4;x++) for (let y=-4;y<=4;y++) {
      const value = coverage(x/dpr-sx, y/dpr-sy, r, dpr); peak=Math.max(peak,value); energy+=value;
    }
    assert(peak >= .35, "subpixel core must remain visible");
    samples.push({sx,sy,peak,energy});
  }
  assert(Math.max(...samples.map(s=>s.energy))/Math.min(...samples.map(s=>s.energy)) < 1.65);
  subpixel.push({dpr,samples});
}

const fixture = createGalaxyBirthArtReviewFixture();
const hash = () => createHash("sha256").update(JSON.stringify(fixture)).digest("hex");
const fingerprint = hash();
const state = reduceGalaxyBirthVisualState(null,{snapshot:fixture.complete});
const layout = createGalaxyBirthArtisticLayout(state.hotspots);
const registry = createGalaxyBirthCanvasRegistry(state,0,{hydrateLatest:true,presentationAdapter:{
  mode:"artistic-morphology", sourceFingerprint:fixture.metadata.geometryFingerprintSha256,
  paper:(paperId,hotspotId,raw)=>mapGalaxyBirthArtisticPaperPosition(layout,{paperId,hotspotId,targetPosition:raw},"artistic-morphology"),
  hotspot:(_id,raw)=>({...raw}),birth:()=>({x:0,y:0,z:0}),
}});
assert.equal(registry.renderPapers.length,6401);
const positions = registry.renderPapers.map(p=>({...p.position}));
const slots = registry.renderPapers.map(p=>p.particleIndex);
const densityState = createGalaxyBirthDensityState(registry.runKey);
const points = registry.renderPapers.map((p,i)=>({paperId:p.paperId,x:(i%160)*5+(i%2)*.2,y:Math.floor(i/160)*1.6,
  representative:p.representative,previewMember:true,inViewport:true,coreRadiusCss:.8}));
const weights = advanceGalaxyBirthDensity(densityState,points,0,{clarityPriority:true});
assert(setGalaxyBirthPaperDensity(registry,weights,true));
const frame = readGalaxyBirthCanvasFrame(registry);
for (const paper of frame.papers) {
  const slot = registry.slots[paper.particleIndex];
  assert.equal(paper.alpha,slot.baseAlpha*(weights.get(paper.paperId)??0),"same-frame upload, not next-frame alpha");
}
assert.deepEqual(registry.renderPapers.map(p=>p.position),positions);
assert.deepEqual(registry.renderPapers.map(p=>p.particleIndex),slots);
assert.equal(registry.diagnostics.identityReplacementCount,0);
assert.equal(hash(),fingerprint);
// Execute the actual small routing closures from Canvas: macro "before" is the
// previous refined shader/density profile, while the older static gate can
// still disable clarity entirely. A text fragment cannot distinguish those.
const routingNames = ["birthMacroReview", "birthCrispProfile", "birthClarityEnabled"];
const routingDeclarations = new Map();
const collectRouting = (node) => {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
    && routingNames.includes(node.name.text)) routingDeclarations.set(node.name.text, node);
  ts.forEachChild(node, collectRouting);
};
collectRouting(syntax);
for (const name of routingNames) assert(routingDeclarations.get(name)?.initializer, name);
const routingSource = routingNames.map((name) =>
  `const ${name} = ${routingDeclarations.get(name).initializer.getText(syntax)};`).join("\n");
const routingCompiled = ts.transpileModule(routingSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const routing = new Function("birthStaticGate", "birthReviewArtDirectionRef", `${routingCompiled}
  return { enabled: birthClarityEnabled(), profile: birthCrispProfile() };`);
for (const clarity of [undefined, "before", "after"]) {
  assert.deepEqual(routing(false, { current: { clarity } }), { enabled: false, profile: "refined" },
    "legacy dynamic/default entry does not opt into a clarity profile");
  assert.deepEqual(routing(true, { current: { clarity } }), { enabled: clarity !== "before", profile: "refined" },
    "legacy static gate retains the original before/off and after/refined routing");
}
assert.deepEqual(routing(false, { current: undefined }), { enabled: false, profile: "refined" });
assert.deepEqual(routing(true, { current: { revision: "macro-gate-A", clarity: "before" } }),
  { enabled: true, profile: "refined" }, "macro before keeps refined clarity enabled");
assert.deepEqual(routing(true, { current: { revision: "macro-gate-A", clarity: "after" } }),
  { enabled: true, profile: "macro-crisp" }, "macro after opts into crisp core and density together");
assert.deepEqual(routing(false, { current: { revision: "macro-gate-A", clarity: "after" } }),
  { enabled: false, profile: "refined" }, "macro profile cannot leak outside the static gate");
assert(source.includes("(!birthMotionPausedRef.current && (birthClarityFading || birthClaritySelectionPending))"));
assert(source.includes("setGalaxyBirthPaperDensity(birthRegistry, density, true)"));
assert(source.includes("if (styleChanged || (changed && !birthClarityFading)) publishBirthDiagnostics(false, !birthClarityFading)"));
assert(review.includes('key={`${run}-${baseline}`}'));
assert(!review.includes('key={`${run}-${baseline}-${clarity}`}'));
console.log(JSON.stringify({status:"PASS", fixture:fixture.size, identityReplacementCount:0,
  selectedCount:densityState.selectedCount, maxConflictWeight:densityState.maxConflictWeight,
  subpixelReference:subpixel, gpuAppearance:"UNVERIFIED", userVisualAcceptance:"UNVERIFIED"},null,2));
