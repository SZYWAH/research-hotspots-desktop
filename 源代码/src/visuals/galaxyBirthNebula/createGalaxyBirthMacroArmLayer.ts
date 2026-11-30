import * as THREE from "three";

export const GALAXY_BIRTH_MACRO_ARM_COUNT = 4;
export const GALAXY_BIRTH_MACRO_ARM_COORDINATE_SCALE = 0.0047;
export const GALAXY_BIRTH_MACRO_ARM_MAX_HALF_WIDTH = 0.04;
const RIBBON_SEGMENTS = 128;
const RIBBON_SECTIONS = [[0, 0.215], [0.252, 0.515], [0.555, 0.765], [0.8, 1]] as const;

/** Layout coordinates have not yet passed through the Canvas scale boundary. */
export type GalaxyBirthMacroArmLayout = {
  scale: number;
  armCount: 4;
  innerRadius: number;
  outerRadius: number;
  spiralCoefficient: number;
};

export type GalaxyBirthMacroArmDiagnostics = {
  semantic: "ambient-non-semantic";
  staticTime: 0;
  instanceCount: number;
  geometryCount: number;
  materialCount: number;
  textureCount: 0;
  drawCalls: number;
  bloomDrawCalls: 0;
  triangleCountPerArm: number;
  layoutScale: number;
  visible: boolean;
  released: boolean;
  fallbackReason: string;
};

const VERTEX = `
attribute float macroArmPhase;
varying vec2 vUv;
varying float vPhase;
uniform float uIntensity;
void main() {
  vUv = uv;
  vPhase = macroArmPhase;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = `
precision highp float;
#define SIDERA_GALAXY_BIRTH_MACRO_ARM_SHADER 1
varying vec2 vUv;
varying float vPhase;
uniform float uIntensity;
void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  float softEdge = 1.0 - smoothstep(0.14, 1.0, across);
  float endFade = smoothstep(0.0, 0.045, vUv.x) * (1.0 - smoothstep(0.93, 1.0, vUv.x));
  float filament = 0.70 + 0.30 * sin(vUv.x * 43.0 + vPhase + vUv.y * 5.0);
  float darkLane = exp(-pow((vUv.y - 0.58) / 0.10, 2.0));
  // Normal blending needs enough coverage to remain perceptible on black;
  // this is still a dim environmental ribbon, never additive starlight.
  float alpha = 0.22 * uIntensity * softEdge * endFade * filament * (1.0 - darkLane * 0.55);
  if (alpha < 0.0004) discard;
  vec3 deepBlue = vec3(0.085, 0.105, 0.22);
  vec3 dimViolet = vec3(0.15, 0.08, 0.24);
  vec3 color = mix(deepBlue, dimViolet, 0.32 + 0.22 * sin(vUv.x * 8.0 + vPhase));
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;

function smoothUnit(value: number) {
  const bounded = THREE.MathUtils.clamp(value, 0, 1);
  return bounded * bounded * (3 - 2 * bounded);
}

/** Four static ribbons, one shared geometry/material, no disc-sized transparent plane. */
export function createGalaxyBirthMacroArmLayer(options: { coordinateScale?: number } = {}) {
  const coordinateScale = options.coordinateScale ?? GALAXY_BIRTH_MACRO_ARM_COORDINATE_SCALE;
  if (!(coordinateScale > 0) || !Number.isFinite(coordinateScale)) throw new Error("Invalid macro arm coordinate scale");
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array((RIBBON_SEGMENTS + 1) * 2 * 3), 3);
  const uvs = new THREE.BufferAttribute(new Float32Array((RIBBON_SEGMENTS + 1) * 2 * 2), 2);
  const phases = new THREE.InstancedBufferAttribute(new Float32Array([0.2, 1.7, 3.4, 5.1]), 1);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("uv", uvs);
  geometry.setAttribute("macroArmPhase", phases);
  const indices: number[] = [];
  for (let index = 0; index < RIBBON_SEGMENTS; index += 1) {
    const start = index / RIBBON_SEGMENTS;
    const end = (index + 1) / RIBBON_SEGMENTS;
    if (!RIBBON_SECTIONS.some(([from, to]) => start >= from && end <= to)) continue;
    const base = index * 2;
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms: { uIntensity: { value: 1 } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const object = new THREE.InstancedMesh(geometry, material, GALAXY_BIRTH_MACRO_ARM_COUNT);
  object.name = "galaxy-birth-macro-arms-ambient-non-semantic";
  object.count = 0;
  object.visible = false;
  object.frustumCulled = false;
  object.renderOrder = -4;
  object.layers.set(0);
  object.raycast = () => undefined;
  let disposed = false;
  let enabled = true;
  let layout: GalaxyBirthMacroArmLayout | null = null;
  let fallbackReason = "";
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();

  function syncVisibility() {
    object.visible = !disposed && enabled && !fallbackReason && object.count > 0;
  }

  function writeRibbon(next: GalaxyBirthMacroArmLayout) {
    for (let index = 0; index <= RIBBON_SEGMENTS; index += 1) {
      const progress = index / RIBBON_SEGMENTS;
      const radius = next.innerRadius + (next.outerRadius - next.innerRadius) * progress;
      const angle = next.spiralCoefficient * Math.log(radius / next.innerRadius);
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      // Analytic normal of r * (cos(k*ln(r/r0)), sin(k*ln(r/r0))).
      const inverseLength = 1 / Math.sqrt(1 + next.spiralCoefficient * next.spiralCoefficient);
      const normalX = -(sine + next.spiralCoefficient * cosine) * inverseLength;
      const normalY = (cosine - next.spiralCoefficient * sine) * inverseLength;
      const section = RIBBON_SECTIONS.find(([from, to]) => progress >= from && progress <= to);
      const taper = section ? smoothUnit((progress - section[0]) / 0.035)
        * smoothUnit((section[1] - progress) / 0.035) : 0;
      const widthVariation = 0.82 + 0.18 * Math.sin(progress * 17 + 0.4);
      const halfWidth = Math.min(GALAXY_BIRTH_MACRO_ARM_MAX_HALF_WIDTH,
        0.015 + 0.024 * progress) * taper * widthVariation;
      for (let side = 0; side < 2; side += 1) {
        const sign = side === 0 ? -1 : 1;
        positions.setXYZ(index * 2 + side,
          radius * cosine + sign * normalX * halfWidth,
          radius * sine + sign * normalY * halfWidth, 0);
        uvs.setXY(index * 2 + side, progress, side);
      }
    }
    positions.needsUpdate = true;
    uvs.needsUpdate = true;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
  }

  function setLayout(next: GalaxyBirthMacroArmLayout | null) {
    if (disposed) return;
    if (!next) {
      layout = null;
      fallbackReason = "";
      object.count = 0;
      syncVisibility();
      return;
    }
    if (next.armCount !== GALAXY_BIRTH_MACRO_ARM_COUNT
      || ![next.scale, next.innerRadius, next.outerRadius, next.spiralCoefficient].every(Number.isFinite)
      || next.scale <= 0 || next.innerRadius <= 0 || next.outerRadius <= next.innerRadius) {
      layout = null;
      object.count = 0;
      fallbackReason = "invalid-macro-arm-layout";
      syncVisibility();
      return;
    }
    if (!layout || layout.innerRadius !== next.innerRadius || layout.outerRadius !== next.outerRadius
      || layout.spiralCoefficient !== next.spiralCoefficient) writeRibbon(next);
    // Only the boundary applies 0.0047; globalScale stays in presentation units.
    scale.setScalar(next.scale * coordinateScale);
    for (let armIndex = 0; armIndex < GALAXY_BIRTH_MACRO_ARM_COUNT; armIndex += 1) {
      matrix.makeRotationZ(armIndex * Math.PI / 2).scale(scale);
      object.setMatrixAt(armIndex, matrix);
    }
    object.instanceMatrix.needsUpdate = true;
    object.count = GALAXY_BIRTH_MACRO_ARM_COUNT;
    layout = { ...next };
    fallbackReason = "";
    syncVisibility();
  }

  function setVisible(visible: boolean) {
    if (disposed) return;
    enabled = visible;
    syncVisibility();
  }

  function diagnostics(): GalaxyBirthMacroArmDiagnostics {
    return { semantic: "ambient-non-semantic", staticTime: 0,
      instanceCount: disposed ? 0 : object.count,
      geometryCount: disposed ? 0 : 1, materialCount: disposed ? 0 : 1,
      textureCount: 0, drawCalls: object.visible ? 1 : 0, bloomDrawCalls: 0,
      triangleCountPerArm: disposed ? 0 : indices.length / 3,
      layoutScale: layout?.scale ?? 0, visible: object.visible, released: disposed, fallbackReason };
  }

  function fail(reason: string) {
    if (disposed) return;
    fallbackReason = reason;
    syncVisibility();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    layout = null;
    object.count = 0;
    object.visible = false;
    object.removeFromParent();
    geometry.dispose();
    material.dispose();
    object.dispose();
  }

  function setIntensity(value: number) {
    if (!disposed) material.uniforms.uIntensity.value = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
  }
  return { object, setLayout, setVisible, setIntensity, diagnostics, getDiagnostics: diagnostics, fail, dispose };
}
