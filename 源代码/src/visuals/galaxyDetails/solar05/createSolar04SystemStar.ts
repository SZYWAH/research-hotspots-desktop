import * as THREE from "three";
import type { Solar04Assets } from "./solar04Assets";
import type { Solar04Parameters } from "./solar04Parameters";
import { createSolar04Exterior, SOLAR04_BLOOM_LAYER } from "./solar04Exterior";
import { bodyFragment, bodyVertex, coronaFragment, coronaVertex } from "./solar04Shaders";
import {createSolar04Core} from './createSolar04Core';
import {solar04Lod} from './solar04Lod';

export type Solar04StarLod = "far" | "transition" | "near" | "surface";

/** Field-for-field compatible with the host createSystemStar diagnostics. */
export interface Solar04VisualState {
  projectedDiameter: number;
  viewportRatio: number;
  focusAttenuation: number;
  lod: Solar04StarLod;
  bodyBlend: number;
  farCoreBlend: number;
  coronaBlend: number;
  coronaCssExtension: number;
  surfaceDetailBlend: number;
  depthOcclusionActive: boolean;
  surfaceBloomBlend: number;
  coronaCloseupBlend: number;
  rotationDegrees: number;
  motionActive: boolean;
  drawCalls: number;
  bloomDrawCalls: number;
}

function unit(value: number): number {
  return Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
}

/**
 * Borrowed assets, no renderer/RAF/UI ownership. All star transforms are Z-up.
 * The returned outer group has host radius .38; only the inner group scales .5 to .38.
 */
export function createSolar04SystemStar(assets: Solar04Assets, parameters: Solar04Parameters) {
  const object = new THREE.Group();
  object.name = "solar04-system-star";
  const solar = new THREE.Group();
  solar.name = "solar04-local-radius-half";
  solar.scale.setScalar(0.76);
  object.add(solar);
  let params = { ...parameters };
  let disposed = false;
  let opacity = 1;
  let focusAttenuation = 1;
  let projectedDiameter = 0;
  let viewportRatio = 0;
  let bodyBlend = 0;
  let farCoreBlend = 1;
  let detailBlend = 0;
  let exteriorBlend = 0;
  let bloomBlend = 0;
  let coronaBlend = 0;
  const core = createSolar04Core(params);
  solar.add(core.object);
  let lod: Solar04StarLod = "far";
  let depthOcclusionActive = false;
  let motionActive = false;
  let lastTime: number | undefined;
  const clocks = { flow: 0, pulse: 0, prominence: 0, rotation: 0 };

  // SphereGeometry's Y-up convention is converted exactly once, for all three meshes.
  const sphere = new THREE.SphereGeometry(0.5, 144, 96).rotateX(Math.PI / 2);
  const displayBody = new THREE.ShaderMaterial({
    name: "solar04-body-display",
    vertexShader: bodyVertex,
    fragmentShader: bodyFragment,
    uniforms: {
      uSurface: { value: assets.surface },
      uActivity: { value: assets.activity },
      uFeet: { value: assets.regions.flatMap((region) => region.footpoints.map((p) => new THREE.Vector3(...p).normalize())) },
      uCenters: { value: assets.regions.map((region) => new THREE.Vector3(...region.center).normalize()) },
      uRadii: { value: assets.regions.map((region) => region.radius) },
      uFlowTime: { value: 0 },
      uPulseTime: { value: 0 },
      uActivityStrength: { value: params.activity },
      uCoreSpread: { value: params.coreSpread },
      uOpacity: { value: 0 },
      uDetailBlend: { value: 0 },
      uExposure: { value: params.exposure },
      uContrast: { value: params.contrast },
      uSaturation: { value: params.saturation },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const rawBody = displayBody.clone();
  rawBody.name = "solar04-body-raw";
  rawBody.defines = { ...rawBody.defines, SOLAR04_RAW: 1 };
  // UniformsUtils.clone clones Texture objects too. Rebind the two borrowed assets.
  rawBody.uniforms.uSurface.value = assets.surface;
  rawBody.uniforms.uActivity.value = assets.activity;
  rawBody.uniforms.uOpacity.value = 1;
  rawBody.transparent = false;
  rawBody.depthWrite = true;
  rawBody.blending = THREE.NoBlending;
  const body = new THREE.Mesh(sphere, displayBody);
  const rawBodyMesh = new THREE.Mesh(sphere, rawBody);
  body.name = "solar04-photosphere";
  rawBodyMesh.name = "solar04-photosphere-hdr";
  rawBodyMesh.layers.set(SOLAR04_BLOOM_LAYER);
  body.renderOrder = rawBodyMesh.renderOrder = 6;
  solar.add(body, rawBodyMesh);

  const depthMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    toneMapped: false,
  });
  const depth = new THREE.Mesh(sphere, depthMaterial);
  depth.name = "solar04-body-depth";
  depth.layers.enable(SOLAR04_BLOOM_LAYER);
  // Host paper bloom lives on layer 1; rear paper glow must share the same
  // opaque star silhouette as the main pass, including the new earlier body.
  depth.layers.enable(1);
  depth.renderOrder = 1;
  solar.add(depth);

  const exterior = createSolar04Exterior(assets.regions, params);
  solar.add(exterior.object);

  const coronaGeometry = new THREE.PlaneGeometry(2, 2);
  const displayCorona = new THREE.ShaderMaterial({
    name: "solar04-corona-display",
    vertexShader: coronaVertex,
    fragmentShader: coronaFragment,
    uniforms: {
      uInvProjection: { value: new THREE.Matrix4() },
      uCameraWorld: { value: new THREE.Matrix4() },
      uStarInverse: { value: new THREE.Matrix4() },
      uStarWorld: { value: new THREE.Matrix4() },
      uViewProjection: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uStrength: { value: params.corona },
      uExtent: { value: params.coronaExtent },
      uOpacity: { value: 0 },
      uExposure: { value: params.exposure },
      uContrast: { value: params.contrast },
      uSaturation: { value: params.saturation },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const rawCorona = displayCorona.clone();
  rawCorona.name = "solar04-corona-raw";
  rawCorona.defines = { ...rawCorona.defines, SOLAR04_RAW: 1 };
  rawCorona.uniforms.uOpacity.value = 1;
  const corona = new THREE.Mesh(coronaGeometry, displayCorona);
  const rawCoronaMesh = new THREE.Mesh(coronaGeometry, rawCorona);
  rawCoronaMesh.layers.set(SOLAR04_BLOOM_LAYER);

  function updateCoronaCamera(material: THREE.ShaderMaterial, camera: THREE.Camera): void {
    const uniforms = material.uniforms;
    uniforms.uInvProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.uCameraWorld.value.copy(camera.matrixWorld);
    uniforms.uStarWorld.value.copy(solar.matrixWorld);
    uniforms.uStarInverse.value.copy(solar.matrixWorld).invert();
    uniforms.uViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  }
  for (const mesh of [corona, rawCoronaMesh]) {
    mesh.name = mesh.material.name;
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    mesh.onBeforeRender = (_renderer, _scene, camera) => updateCoronaCamera(mesh.material, camera);
    solar.add(mesh);
  }

  function applyVisibility(): void {
    const sceneOpacity = opacity * focusAttenuation;
    const effectiveOpacity = sceneOpacity * bodyBlend;
    solar.visible = !disposed && projectedDiameter > 0 && sceneOpacity > 0;
    core.setOpacity(sceneOpacity * farCoreBlend);
    body.visible = rawBodyMesh.visible = bodyBlend > 0;
    displayBody.uniforms.uOpacity.value = effectiveOpacity;
    for (const material of [displayBody,rawBody]) material.uniforms.uDetailBlend.value=detailBlend;
    displayCorona.uniforms.uOpacity.value = effectiveOpacity * coronaBlend;
    // Only the corona's own emergence goes into raw alpha. Overall fade stays
    // in the bloom overlay, once; body and exterior raw emission remain full.
    rawCorona.uniforms.uOpacity.value = coronaBlend;
    exterior.setOpacity(effectiveOpacity * exteriorBlend);
    exterior.object.visible = exteriorBlend > 0;
    corona.visible = rawCoronaMesh.visible = coronaBlend > 0 && params.corona > 0 && params.coronaExtent > 0;
    depthOcclusionActive = solar.visible && effectiveOpacity >= 0.98;
    depth.visible = depthOcclusionActive;
    // Raw body writes layer2 depth even before the display layer becomes opaque.
  }

  function setParameters(next: Solar04Parameters): void {
    if (disposed) return;
    params = { ...next };
    core.setParameters(params);
    for (const material of [displayBody, rawBody, displayCorona, rawCorona]) {
      material.uniforms.uExposure.value = params.exposure;
      material.uniforms.uContrast.value = params.contrast;
      material.uniforms.uSaturation.value = params.saturation;
    }
    for (const material of [displayBody, rawBody]) {
      material.uniforms.uActivityStrength.value = params.activity;
      material.uniforms.uCoreSpread.value = params.coreSpread;
    }
    for (const material of [displayCorona, rawCorona]) {
      material.uniforms.uStrength.value = params.corona;
      material.uniforms.uExtent.value = params.coronaExtent;
    }
    exterior.setParameters(params);
    applyVisibility();
  }

  const center = new THREE.Vector3();
  const viewCenter = new THREE.Vector3();
  applyVisibility();

  return {
    object,
    setParameters,
    setOpacity(next: number): void {
      if (disposed) return;
      opacity = unit(next);
      applyVisibility();
    },
    setFocusAttenuation(next: number): void {
      if (disposed) return;
      focusAttenuation = unit(next);
      applyVisibility();
    },
    /** Optional facade override for this frame. updateProjection recomputes the default LOD blend. */
    setBodyBlend(next: number, nextFarCoreBlend?: number): void {
      if (disposed) return;
      bodyBlend = unit(next);
      farCoreBlend = nextFarCoreBlend === undefined ? 1 - bodyBlend : unit(nextFarCoreBlend);
      applyVisibility();
    },
    /** Pass active host seconds, also while paused; each enabled channel accumulates independently. */
    setAnimation(time: number, motionStrength: number): void {
      if (disposed || !Number.isFinite(time)) return;
      const step = lastTime === undefined ? 0 : Math.max(0, time - lastTime) * unit(motionStrength);
      lastTime = time;
      if (params.surfaceMotion) clocks.flow += step * params.surfaceSpeed;
      if (params.activityMotion) clocks.pulse += step * params.pulseSpeed;
      if (params.prominenceMotion) clocks.prominence += step * params.prominenceSpeed;
      if (params.rotation) clocks.rotation += step * params.rotationSpeed;
      motionActive = motionStrength > 0.001 && (
        (params.surfaceMotion && params.surfaceSpeed > 0)
        || (params.activityMotion && params.pulseSpeed > 0)
        || (params.prominenceMotion && params.prominenceSpeed > 0)
        || (params.rotation && params.rotationSpeed > 0)
      );
      solar.rotation.z = ((clocks.rotation / 60) * Math.PI * 2) % (Math.PI * 2);
      for (const material of [displayBody, rawBody]) {
        material.uniforms.uFlowTime.value = clocks.flow;
        material.uniforms.uPulseTime.value = clocks.pulse;
      }
      for (const material of [displayCorona, rawCorona]) material.uniforms.uTime.value = clocks.prominence;
      exterior.setAnimation(clocks.prominence);
    },
    updateProjection(camera: THREE.Camera, width: number, height: number): boolean {
      if (disposed || !Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return false;
      solar.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      center.setFromMatrixPosition(solar.matrixWorld);
      viewCenter.copy(center).applyMatrix4(camera.matrixWorldInverse);
      const viewDepth = -viewCenter.z;
      const diameter = solar.matrixWorld.getMaxScaleOnAxis(); // local diameter is 1
      const perspective = camera.projectionMatrix.elements[15] === 0;
      const nextDiameter = viewDepth > 0
        ? diameter * Math.abs(camera.projectionMatrix.elements[5]) * height / (perspective ? 2 * viewDepth : 2)
        : 0;
      const nextRatio = nextDiameter / height;
      const weights = solar04Lod(nextDiameter);
      const nextBlend = weights.body;
      const nextLod: Solar04StarLod = nextDiameter <= 6 ? 'far'
        : nextDiameter < 40 ? 'transition' : nextDiameter < 220 ? 'near' : 'surface';
      const changed = Math.abs(nextDiameter - projectedDiameter) > 0.05
        || Math.abs(nextRatio - viewportRatio) > 0.0001
        || Math.abs(nextBlend - bodyBlend) > 0.001 || nextLod !== lod;
      projectedDiameter = nextDiameter;
      viewportRatio = nextRatio;
      bodyBlend = nextBlend;
      farCoreBlend = weights.core;
      detailBlend = weights.detail;
      exteriorBlend = weights.exterior;
      bloomBlend = weights.bloom;
      coronaBlend = weights.corona;
      lod = nextLod;
      core.setProjection(width,height,projectedDiameter);
      applyVisibility();
      updateCoronaCamera(displayCorona, camera);
      updateCoronaCamera(rawCorona, camera);
      return changed;
    },
    getBloomOpacity(): number {
      return !disposed && solar.visible ? opacity * focusAttenuation * bodyBlend * bloomBlend : 0;
    },
    getVisualState(): Solar04VisualState {
      const visible = !disposed && solar.visible;
      return {
        projectedDiameter,
        viewportRatio,
        focusAttenuation,
        lod,
        bodyBlend,
        farCoreBlend,
        coronaBlend: visible && corona.visible ? bodyBlend * coronaBlend : 0,
        coronaCssExtension: projectedDiameter * 0.5 * 0.27 * params.coronaExtent,
        surfaceDetailBlend: detailBlend,
        depthOcclusionActive,
        surfaceBloomBlend: visible && params.bloom ? bodyBlend * bloomBlend : 0,
        coronaCloseupBlend: 1,
        rotationDegrees: THREE.MathUtils.radToDeg(solar.rotation.z),
        motionActive,
        drawCalls: visible ? Number(body.visible) + Number(core.object.visible) + (exterior.object.visible ? exterior.getDrawCalls() : 0) + Number(corona.visible) + Number(depthOcclusionActive) : 0,
        bloomDrawCalls: visible && params.bloom && bloomBlend > 0
          ? 1 + (exterior.object.visible ? exterior.getRawDrawCalls() : 0) + Number(rawCoronaMesh.visible) + Number(depthOcclusionActive) : 0,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      solar.visible = false;
      depthOcclusionActive = false;
      core.dispose();
      sphere.dispose();
      coronaGeometry.dispose();
      displayBody.dispose();
      rawBody.dispose();
      depthMaterial.dispose();
      displayCorona.dispose();
      rawCorona.dispose();
      exterior.dispose();
      solar.clear();
      object.clear();
    },
  };
}
