import * as THREE from "three";
import type { GalaxyBirthMorphologyDescriptor } from "../../lib/galaxyBirthArtisticLayout";

export const GALAXY_BIRTH_OPTICAL_COORDINATE_SCALE = 0.0047;
export const GALAXY_BIRTH_OPTICAL_MAX_INSTANCES = 160;

export type GalaxyBirthOpticalFrame = {
  camera: THREE.Camera;
  intensity?: number;
  /** Omit in global view. Other galaxies dim to 20% while this one is foreground. */
  primaryHotspotId?: string | null;
  /** CSS pixels, without DPR. Omit to preserve the existing local optical behavior. */
  projectedDiameterCssByHotspotId?: ReadonlyMap<string, number> | null;
  /** DEV organic review only. null means global; a real ID means selected close-up. */
  organicReviewFocusHotspotId?: string | null;
  viewportWidthCss?: number;
  viewportHeightCss?: number;
};
export type GalaxyBirthOpticalDiagnostics = {
  semantic: "ambient-non-semantic";
  staticTime: 0;
  instanceCount: number;
  catalogCount: number;
  geometryCount: number;
  materialCount: number;
  textureCount: 0;
  bloomDrawCalls: 0;
  released: boolean;
  rejectedCount: number;
  softHaloCount: number;
  fallbackReason: string;
};

const VERTEX = `
attribute vec4 opticalShape;
attribute vec4 opticalArms;
attribute float opticalVisibility;
varying vec2 vUv;
varying vec4 vShape;
varying vec4 vArms;
varying float vVisibility;
void main() {
  vUv = uv; vShape = opticalShape; vArms = opticalArms;
  vVisibility = opticalVisibility;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = `
precision highp float;
#define SIDERA_GALAXY_BIRTH_OPTICAL_SHADER 1
uniform float intensity;
varying vec2 vUv;
varying vec4 vShape;
varying vec4 vArms;
varying float vVisibility;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  float morphology = vShape.x;
  float coreRadius = max(0.035, vShape.y);
  float paperPresence = vShape.w;
  float edge = 1.0 - smoothstep(0.74, 1.0, r);
  if (paperPresence < 0.0) {
    // A count-bounded aggregate glow, not a miniature paper galaxy or star.
    float irregular = 0.86 + 0.14 * sin(p.x * 9.0 + p.y * 13.0 + vArms.z);
    float light = exp(-pow(r * 2.6, 1.7)) * edge * irregular;
    float alpha = min(0.12, light * 0.12) * intensity * vVisibility * -paperPresence;
    if (alpha < 0.0004) discard;
    gl_FragColor = vec4(vec3(0.25, 0.34, 0.53), alpha);
    #include <colorspace_fragment>
    return;
  }
  float disk = exp(-r * 3.9) * edge;
  float core = exp(-pow(r / coreRadius, 1.45) * 2.0);
  float angle = atan(p.y, p.x);
  float innerRadius = morphology > 0.5 && morphology < 1.5 ? max(0.15, vArms.w) : 0.15;
  float twist = vArms.y * log(max(r, innerRadius) / innerRadius) + vArms.z;
  float phase = vArms.x * (angle - twist);
  float armBand = pow(max(0.0, 0.5 + 0.5 * cos(phase)), 5.0);
  float armInner = coreRadius * 1.5;
  float armWindow = smoothstep(armInner, max(0.3, armInner + 0.05), r) * edge;
  // Broad arm light and a narrow adjacent dark lane, no extra semantic star points.
  float dustLane = pow(max(0.0, 0.5 + 0.5 * cos(phase + 0.38)), 18.0);
  float fibers = 0.77 + 0.23 * sin(r * 79.0 + angle * 9.0 + sin(angle * 19.0));
  float arm = armBand * armWindow * exp(-r * 1.55) * fibers;
  float barAngle = angle - vArms.z;
  vec2 q = vec2(cos(barAngle), sin(barAngle)) * r;
  float bar = exp(-pow(q.x / 0.31, 2.0) - pow(q.y / 0.043, 2.0));
  float spiralWeight = morphology < 1.5 ? 1.0 : 0.0;
  float sparseWeight = morphology > 2.5 ? 0.3 : 1.0;
  float ellipticalWeight = morphology > 1.5 && morphology < 2.5 ? 1.0 : 0.0;
  float density = disk * (0.26 + ellipticalWeight * 0.35) + core * 0.55;
  density += spiralWeight * (arm * 0.48 + bar * vArms.w * 0.30);
  density *= 1.0 - spiralWeight * dustLane * armWindow * 0.34;
  density *= sparseWeight;
  vec3 outerColor = vec3(0.12, 0.18, 0.32);
  vec3 armColor = vec3(0.24, 0.31, 0.51);
  vec3 coreColor = vec3(0.60, 0.49, 0.34);
  vec3 color = mix(outerColor, armColor, armBand * spiralWeight * 0.6);
  color = mix(color, coreColor, clamp(core * 0.86 + ellipticalWeight * 0.16, 0.0, 1.0));
  // A bounded surface light, visibly below the sharp paper cores. The former
  // double attenuation made the disc disappear against black at normal exposure.
  float alpha = min(0.33, density * 0.60) * intensity * vVisibility * paperPresence;
  if (alpha < 0.0004) discard;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;

/** Static decorative light only. No clock, texture, picking, renderer, or own render loop. */
export function createGalaxyBirthOpticalLayer(options: { coordinateScale?: number } = {}) {
  const coordinateScale = options.coordinateScale ?? GALAXY_BIRTH_OPTICAL_COORDINATE_SCALE;
  if (!(coordinateScale > 0) || !Number.isFinite(coordinateScale)) throw new Error("Invalid optical coordinate scale");
  const geometry = new THREE.PlaneGeometry(2, 2, 1, 1);
  const shape = new THREE.InstancedBufferAttribute(new Float32Array(GALAXY_BIRTH_OPTICAL_MAX_INSTANCES * 4), 4);
  const arms = new THREE.InstancedBufferAttribute(new Float32Array(GALAXY_BIRTH_OPTICAL_MAX_INSTANCES * 4), 4);
  const visibility = new THREE.InstancedBufferAttribute(new Float32Array(GALAXY_BIRTH_OPTICAL_MAX_INSTANCES), 1);
  geometry.setAttribute("opticalShape", shape);
  geometry.setAttribute("opticalArms", arms);
  geometry.setAttribute("opticalVisibility", visibility);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    uniforms: { intensity: { value: 1 } },
    transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const object = new THREE.InstancedMesh(geometry, material, GALAXY_BIRTH_OPTICAL_MAX_INSTANCES);
  object.name = "galaxy-birth-optical-ambient-non-semantic";
  object.count = 0;
  object.visible = false;
  object.frustumCulled = false;
  object.renderOrder = -3;
  object.layers.set(0);
  object.raycast = () => undefined;
  let disposed = false;
  let enabled = true;
  let catalogCount = 0;
  let rejectedCount = 0;
  let fallbackReason = "";
  let softHaloCount = 0;
  let catalog: GalaxyBirthMorphologyDescriptor[] = [];
  const order: { descriptor: GalaxyBirthMorphologyDescriptor; depth: number }[] = [];
  const matrix = new THREE.Matrix4();
  const center = new THREE.Vector3();
  const position = new THREE.Vector3();
  const edgePosition = new THREE.Vector3();
  const projectedCenter = new THREE.Vector3();
  const projectedEdge = new THREE.Vector3();

  function setCatalog(descriptors: readonly GalaxyBirthMorphologyDescriptor[]) {
    if (disposed) return;
    catalogCount = descriptors.length;
    const unique = new Map<string, GalaxyBirthMorphologyDescriptor>();
    rejectedCount = 0;
    for (const descriptor of descriptors) {
      const values = [descriptor.center.x, descriptor.center.y, descriptor.center.z,
        descriptor.basisX.x, descriptor.basisX.y, descriptor.basisX.z,
        descriptor.basisY.x, descriptor.basisY.y, descriptor.basisY.z,
        descriptor.normal.x, descriptor.normal.y, descriptor.normal.z,
        descriptor.radius, descriptor.axisRatio, descriptor.armPitch, descriptor.armPhase,
        descriptor.coreRadiusFraction, descriptor.discThicknessFraction, descriptor.barStrength];
      if (!descriptor.hotspotId || values.some((value) => !Number.isFinite(value))
        || descriptor.radius <= 0 || descriptor.axisRatio <= 0 || descriptor.paperCount <= 0) {
        rejectedCount += 1;
        continue;
      }
      unique.set(descriptor.hotspotId, { ...descriptor, center: { ...descriptor.center },
        basisX: { ...descriptor.basisX }, basisY: { ...descriptor.basisY }, normal: { ...descriptor.normal } });
    }
    catalog = [...unique.values()].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)
      || b.paperCount - a.paperCount || a.hotspotId.localeCompare(b.hotspotId)).slice(0, GALAXY_BIRTH_OPTICAL_MAX_INSTANCES);
    order.length = 0;
    order.push(...catalog.map((descriptor) => ({ descriptor, depth: 0 })));
    object.count = catalog.length;
    object.visible = enabled && !fallbackReason && catalog.length > 0;
  }

  function setVisible(visible: boolean) {
    if (disposed) return;
    enabled = visible;
    object.visible = enabled && !fallbackReason && object.count > 0 && material.uniforms.intensity.value > 0;
  }

  function update(frame: GalaxyBirthOpticalFrame) {
    if (disposed) return;
    material.uniforms.intensity.value = THREE.MathUtils.clamp(frame.intensity ?? 1, 0, 1.5);
    object.visible = enabled && !fallbackReason && object.count > 0 && material.uniforms.intensity.value > 0;
    frame.camera.updateWorldMatrix(true, false);
    object.updateWorldMatrix(true, false);
    for (const item of order) {
      position.set(item.descriptor.center.x, item.descriptor.center.y, item.descriptor.center.z).multiplyScalar(coordinateScale)
        .applyMatrix4(object.matrixWorld).applyMatrix4(frame.camera.matrixWorldInverse);
      item.depth = -position.z;
    }
    order.sort((a, b) => b.depth - a.depth || a.descriptor.hotspotId.localeCompare(b.descriptor.hotspotId));
    const organic = frame.organicReviewFocusHotspotId !== undefined;
    const focusedId = frame.organicReviewFocusHotspotId;
    const counts = organic ? catalog.map((item) => Math.log1p(item.paperCount)) : [];
    const minCount = counts.length ? Math.min(...counts) : 0;
    const maxCount = counts.length ? Math.max(...counts) : 0;
    softHaloCount = 0;
    for (let index = 0; index < order.length; index += 1) {
      const descriptor = order[index].descriptor;
      center.set(descriptor.center.x, descriptor.center.y, descriptor.center.z).multiplyScalar(coordinateScale);
      let radius = descriptor.radius * coordinateScale;
      const x = descriptor.basisX;
      const y = descriptor.basisY;
      const z = descriptor.normal;
      const softHalo = organic && (!focusedId || descriptor.hotspotId !== focusedId);
      if (softHalo) {
        softHaloCount += 1;
        if ((frame.viewportWidthCss ?? 0) > 0 && (frame.viewportHeightCss ?? 0) > 0) {
          projectedCenter.copy(center).applyMatrix4(object.matrixWorld).project(frame.camera);
          edgePosition.set(center.x + x.x * radius, center.y + x.y * radius, center.z + x.z * radius);
          projectedEdge.copy(edgePosition).applyMatrix4(object.matrixWorld).project(frame.camera);
          const diameter = Math.hypot((projectedEdge.x - projectedCenter.x) * frame.viewportWidthCss!,
            (projectedEdge.y - projectedCenter.y) * frame.viewportHeightCss!);
          if (Number.isFinite(diameter) && diameter > 0.01) {
            radius *= THREE.MathUtils.clamp(THREE.MathUtils.clamp(diameter, 12, 30) / diameter, 0.25, 6);
          }
        }
      }
      // Plane size=2; radius is applied exactly once, preserving raw V20 centers.
      matrix.set(
        x.x * radius, y.x * radius * descriptor.axisRatio, z.x, center.x,
        x.y * radius, y.y * radius * descriptor.axisRatio, z.y, center.y,
        x.z * radius, y.z * radius * descriptor.axisRatio, z.z, center.z,
        0, 0, 0, 1,
      );
      object.setMatrixAt(index, matrix);
      const kind = { spiral: 0, barred: 1, elliptical: 2, sparse: 3 }[descriptor.morphology];
      const count = Math.log1p(descriptor.paperCount);
      const rank = maxCount > minCount ? (count - minCount) / (maxCount - minCount) : 0.5;
      shape.setXYZW(index, kind, descriptor.coreRadiusFraction, descriptor.discThicknessFraction,
        softHalo ? -(0.75 + rank * 0.25)
          : THREE.MathUtils.clamp(Math.sqrt(descriptor.paperCount / 35), 0.15, 1));
      arms.setXYZW(index, descriptor.armCount, descriptor.armPitch, descriptor.armPhase, descriptor.barStrength);
      const diameter = frame.projectedDiameterCssByHotspotId?.get(descriptor.hotspotId);
      const progress = Number.isFinite(diameter) ? THREE.MathUtils.clamp(((diameter as number) - 48) / (180 - 48), 0, 1) : 0;
      const nearMix = frame.projectedDiameterCssByHotspotId == null ? 1 : progress * progress * (3 - 2 * progress);
      const foregroundMix = !frame.primaryHotspotId || descriptor.hotspotId === frame.primaryHotspotId ? 1 : 0.2;
      visibility.setX(index, softHalo ? focusedId ? 0.24 : 1 : foregroundMix * nearMix);
    }
    object.instanceMatrix.needsUpdate = true;
    shape.needsUpdate = arms.needsUpdate = visibility.needsUpdate = true;
  }
  function diagnostics(): GalaxyBirthOpticalDiagnostics {
    return { semantic: "ambient-non-semantic", staticTime: 0,
      instanceCount: disposed ? 0 : object.count, catalogCount,
      geometryCount: disposed ? 0 : 1, materialCount: disposed ? 0 : 1,
      textureCount: 0, bloomDrawCalls: 0, released: disposed, rejectedCount,
      softHaloCount: disposed ? 0 : softHaloCount, fallbackReason };
  }
  function fail(reason: string) {
    if (disposed) return;
    fallbackReason = reason;
    object.visible = false;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    object.visible = false;
    object.count = 0;
    object.removeFromParent();
    catalog = [];
    order.length = 0;
    geometry.dispose(); material.dispose(); object.dispose();
  }
  return { object, setCatalog, setVisible, update, diagnostics, fail, dispose };
}
