import * as THREE from "three";
import { GALAXY_BIRTH_ORGANIC_DETAIL_COUNT, GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION,
  GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION_V3, organicArmNormal, organicArmPoint,
  organicArmWidth, organicMacroV3Height, type GalaxyBirthOrganicMacroLayout,
} from "../../lib/galaxyBirthOrganicMacroLayout.ts";

const SEGMENTS = 128;
const COORDINATE_SCALE = 0.0047;
const ARM_GAPS = [
  [[0.17, 0.22], [0.49, 0.53], [0.76, 0.80]],
  [[0.27, 0.31], [0.60, 0.65], [0.86, 0.90]],
  [[0.12, 0.16], [0.42, 0.47], [0.74, 0.79]],
  [[0.20, 0.25], [0.55, 0.59], [0.82, 0.86]],
] as const;

const ARM_VERTEX = `
attribute float aKind;
attribute float aPhase;
varying vec2 vUv;
varying float vKind;
varying float vPhase;
void main() {
  vUv = uv; vKind = aKind; vPhase = aPhase;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const ARM_FRAGMENT = `
precision highp float;
#define SIDERA_GALAXY_BIRTH_ORGANIC_MACRO_SHADER 1
varying vec2 vUv;
varying float vKind;
varying float vPhase;
uniform float uIntensity;
uniform float uContinuous;
void main() {
  float alpha;
  vec3 color;
  if (vKind > 0.5) {
    float radius = length(vUv * 2.0 - 1.0);
    alpha = 0.095 * uIntensity * pow(max(0.0, 1.0 - radius), 2.2);
    color = vec3(0.17, 0.22, 0.31);
  } else {
    float across = abs(vUv.y * 2.0 - 1.0);
    float soft = 1.0 - smoothstep(0.18, 1.0, across);
    float fibers = 0.67 + 0.33 * sin(vUv.x * 37.0 + vPhase + vUv.y * 8.0);
    float dust = 1.0 - 0.52 * exp(-pow((vUv.y - 0.58) / 0.11, 2.0));
    float edge = smoothstep(0.0, 0.04, vUv.x) * (1.0 - smoothstep(0.95, 1.0, vUv.x));
    float strand = 0.5 + 0.5 * sin(vUv.x * 23.0 + vPhase + 0.7 * sin(vUv.x * 10.0));
    float brokenButConnected = 0.18 + 0.82 * smoothstep(0.08, 0.91, strand);
    float fineFibers = 0.75 + 0.25 * sin(vUv.x * 71.0 + vUv.y * 17.0 + vPhase);
    float original = 0.16 * uIntensity * soft * fibers * dust * edge;
    float continuous = 0.20 * uIntensity * soft * fibers * fineFibers * dust * edge * brokenButConnected;
    alpha = mix(original, continuous, uContinuous);
    color = mix(vec3(0.085, 0.13, 0.25), vec3(0.17, 0.105, 0.25),
      0.40 + 0.22 * sin(vUv.x * 9.0 + vPhase));
  }
  if (alpha < 0.0004) discard;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;
const STAR_VERTEX = `
attribute float aSize;
attribute float aBrightness;
varying float vBrightness;
uniform float uPixelRatio;
void main() {
  vBrightness = aBrightness;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = max(1.0, aSize * uPixelRatio);
}`;
const STAR_FRAGMENT = `
precision highp float;
#define SIDERA_GALAXY_BIRTH_ORGANIC_MACRO_SHADER 1
varying float vBrightness;
uniform float uIntensity;
void main() {
  float radius = length(gl_PointCoord * 2.0 - 1.0);
  float alpha = vBrightness * uIntensity * (1.0 - smoothstep(0.35, 1.0, radius));
  if (alpha < 0.001) discard;
  gl_FragColor = vec4(vec3(0.43, 0.53, 0.72), alpha);
  #include <colorspace_fragment>
}`;

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 16777619) >>> 0;
  return result / 0x100000000;
}

/** Two low-light nonsemantic objects within the existing scene and renderer. */
export function createGalaxyBirthOrganicMacroLayer() {
  const group = new THREE.Group();
  group.name = "galaxy-birth-organic-macro-ambient-non-semantic";
  group.layers.set(0);
  const armMaterial = new THREE.ShaderMaterial({ uniforms: {
    uIntensity: { value: 1 }, uContinuous: { value: 0 },
  },
    vertexShader: ARM_VERTEX, fragmentShader: ARM_FRAGMENT, transparent: true,
    depthWrite: false, depthTest: true, blending: THREE.NormalBlending,
    side: THREE.DoubleSide, toneMapped: false });
  const starMaterial = new THREE.ShaderMaterial({ uniforms: {
    uIntensity: { value: 1 }, uPixelRatio: { value: 1.25 },
  }, vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, transparent: true,
  depthWrite: false, depthTest: true, blending: THREE.NormalBlending, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), armMaterial);
  mesh.name = "galaxy-birth-organic-arms-ambient-non-semantic";
  mesh.frustumCulled = false; mesh.renderOrder = -4; mesh.raycast = () => undefined;
  const stars = new THREE.Points(new THREE.BufferGeometry(), starMaterial);
  stars.name = "galaxy-birth-organic-fine-stars-ambient-non-semantic";
  stars.frustumCulled = false; stars.renderOrder = -3; stars.raycast = () => undefined;
  group.add(mesh, stars);
  group.visible = false;
  let layout: GalaxyBirthOrganicMacroLayout | null = null;
  let enabled = true;
  let fineStarsEnabled = true;
  let released = false;
  let fallbackReason = "";
  let triangleCount = 0;
  let fineStarCount = 0;

  function syncVisibility() {
    group.visible = !released && enabled && Boolean(layout) && !fallbackReason;
    stars.visible = group.visible && fineStarsEnabled;
  }
  function writeGeometry(next: GalaxyBirthOrganicMacroLayout) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const kinds: number[] = [];
    const phases: number[] = [];
    const indices: number[] = [];
    for (let armIndex = 0; armIndex < 4; armIndex += 1) {
      const base = positions.length / 3;
      for (let sample = 0; sample <= SEGMENTS; sample += 1) {
        const progress = sample / SEGMENTS;
        const radius = next.innerRadiusFraction + (next.outerRadiusFraction - next.innerRadiusFraction) * progress;
        const point = organicArmPoint(next, armIndex, radius);
        const normal = organicArmNormal(next, armIndex, radius);
        const width = organicArmWidth(next.arms[armIndex]!, radius) * next.globalScale;
        for (const sign of [-1, 1]) {
          const x = point.x + sign * normal.x * width;
          const y = point.y + sign * normal.y * width;
          positions.push(x, y, next.kind === "organic-v3" ? organicMacroV3Height(x, y, next.globalScale) : 0);
          uvs.push(progress, sign < 0 ? 0 : 1);
          kinds.push(0); phases.push(next.arms[armIndex]!.wavePhase);
        }
      }
      for (let segment = 0; segment < SEGMENTS; segment += 1) {
        const progress = (segment + 0.5) / SEGMENTS;
        if (next.kind === "organic-v2"
          && ARM_GAPS[armIndex]!.some(([start, end]) => progress >= start && progress <= end)) continue;
        const vertex = base + segment * 2;
        indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
      }
    }
    const coreBase = positions.length / 3;
    const coreRadius = next.globalScale * 0.20;
    for (const [x, y, u, v] of [[-1, -1, 0, 0], [1, -1, 1, 0],
      [-1, 1, 0, 1], [1, 1, 1, 1]]) {
      positions.push(x * coreRadius, y * coreRadius, -next.globalScale * 0.009);
      uvs.push(u, v); kinds.push(1); phases.push(0);
    }
    indices.push(coreBase, coreBase + 1, coreBase + 2, coreBase + 1, coreBase + 3, coreBase + 2);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("aKind", new THREE.Float32BufferAttribute(kinds, 1));
    geometry.setAttribute("aPhase", new THREE.Float32BufferAttribute(phases, 1));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    mesh.geometry.dispose(); mesh.geometry = geometry;
    triangleCount = indices.length / 3;
  }
  function writeFineStars(next: GalaxyBirthOrganicMacroLayout) {
    const positions: number[] = [];
    const sizes: number[] = [];
    const brightness: number[] = [];
    const scale = next.globalScale;
    for (let index = 0; index < GALAXY_BIRTH_ORGANIC_DETAIL_COUNT; index += 1) {
      const id = `${next.layoutFingerprint}:${index}`;
      const zoneSeed = hash(`${id}:zone`);
      const armIndex = Math.floor(hash(`${id}:arm`) * 4);
      const radiusSeed = hash(`${id}:radius`);
      let x: number; let y: number;
      if (zoneSeed < 0.74) {
        const radius = next.innerRadiusFraction + (next.outerRadiusFraction - next.innerRadiusFraction) * Math.sqrt(radiusSeed);
        const point = organicArmPoint(next, armIndex, radius);
        const normal = organicArmNormal(next, armIndex, radius);
        const width = organicArmWidth(next.arms[armIndex]!, radius) * scale;
        const offset = (hash(`${id}:offset`) * 2 - 1) * width * 1.25;
        x = point.x + normal.x * offset;
        y = point.y + normal.y * offset;
      } else {
        const radius = zoneSeed < 0.91 ? 0.20 + 0.78 * Math.sqrt(radiusSeed)
          : zoneSeed < 0.965 ? 0.04 + 0.28 * radiusSeed : 0.88 + 0.17 * radiusSeed;
        const angle = hash(`${id}:angle`) * Math.PI * 2;
        x = scale * radius * Math.cos(angle);
        y = scale * radius * Math.sin(angle);
      }
      positions.push(x, y, (next.kind === "organic-v3" ? organicMacroV3Height(x, y, scale) : 0)
        + scale * 0.023 * (hash(`${id}:depth`) - 0.5));
      sizes.push(0.72 + hash(`${id}:size`) * 0.42);
      brightness.push(0.11 + hash(`${id}:brightness`) * 0.11);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("aSize", new THREE.Float32BufferAttribute(sizes, 1));
    geometry.setAttribute("aBrightness", new THREE.Float32BufferAttribute(brightness, 1));
    geometry.computeBoundingSphere();
    stars.geometry.dispose(); stars.geometry = geometry;
    fineStarCount = GALAXY_BIRTH_ORGANIC_DETAIL_COUNT;
  }
  function setLayout(next: GalaxyBirthOrganicMacroLayout | null) {
    if (released) return;
    layout = null;
    if (!next) { fineStarCount = 0; syncVisibility(); return; }
    if (!((next.kind === "organic-v2" && next.version === GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION)
      || (next.kind === "organic-v3" && next.version === GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION_V3))
      || next.armCount !== 4
      || !Number.isFinite(next.globalScale) || next.globalScale <= 0) {
      fallbackReason = "invalid-organic-layout"; syncVisibility(); return;
    }
    writeGeometry(next); writeFineStars(next);
    armMaterial.uniforms.uContinuous.value = next.kind === "organic-v3" ? 1 : 0;
    group.scale.setScalar(COORDINATE_SCALE);
    layout = next; fallbackReason = ""; syncVisibility();
  }
  function setVisible(value: boolean) { enabled = value; syncVisibility(); }
  function setFineStarsVisible(value: boolean) { fineStarsEnabled = value; syncVisibility(); }
  function setIntensity(value: number) {
    const intensity = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
    armMaterial.uniforms.uIntensity.value = intensity;
    starMaterial.uniforms.uIntensity.value = intensity;
  }
  function setPixelRatio(value: number) {
    starMaterial.uniforms.uPixelRatio.value = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 1, 1.25) : 1;
  }
  function diagnostics() {
    return { semantic: "ambient-non-semantic" as const, staticTime: 0 as const,
      instanceCount: group.visible ? 4 : 0, fineStarCount: stars.visible ? fineStarCount : 0,
      geometryCount: released ? 0 : 2, materialCount: released ? 0 : 2, textureCount: 0 as const,
      drawCalls: group.visible ? (stars.visible ? 2 : 1) : 0, bloomDrawCalls: 0 as const, triangleCount,
      layoutScale: layout?.globalScale ?? 0, layoutVersion: layout?.version ?? "",
      visible: group.visible, released, fallbackReason };
  }
  function fail(reason: string) { fallbackReason = reason; syncVisibility(); }
  function dispose() {
    if (released) return;
    released = true; layout = null; group.visible = false; group.removeFromParent();
    mesh.geometry.dispose(); stars.geometry.dispose(); armMaterial.dispose(); starMaterial.dispose();
  }
  return { object: group, setLayout, setVisible, setFineStarsVisible, setIntensity, setPixelRatio, diagnostics, fail, dispose };
}
