import * as THREE from 'three';
import type { Paper03Assets } from './paperStarAssets';
import { paper03ColorGLSL, paper03CoreFragment, paper03GlowFragment, paper03ScreenVertex } from './paper03Shaders';

export interface Paper03InspectionVisualConfiguration {
  paperId: string;
  canonicalId?: string;
  requestId?: string | number;
  representative: boolean;
  representativeRank: number;
  /** Accepted for host compatibility; the authored GLB palette is not recolored. */
  bodyColor?: string | THREE.Color;
  haloColor?: string | THREE.Color;
  source?: string;
}
export interface Paper03InspectionVisualFrame {
  worldPosition: THREE.Vector3 | undefined;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  viewportWidth: number;
  viewportHeight: number;
  /** Ownership alpha ONLY. Angular expansion comes from the physical projection. */
  inspectionBlend: number;
  compactDiameter: number;
  worldDiameter: number;
  targetBodyDiameterPx: number;
  compactLod: number;
  centered: boolean;
  fullscreen: boolean;
  wideLayout: boolean;
  timeSeconds: number;
  motionStrength: number;
  targetId?: string;
  requestId?: string | number;
  journeyState?: string;
}
export interface Paper03InspectionVisualState {
  visualType: 'paper03-star';
  projectedDiameter: number;
  viewportRatio: number;
  drawCalls: number;
  bloomDrawCalls: number;
  energyDetailBlend: number;
  energyBloomOpacity: number;
  energyWispCount: number;
  energyCarrierScale: number;
  energyCloseupCompactness: number;
  energyVisibleRadius: number;
  energyBodyCoreDiameter: number;
  energyBodyCoreBlend: number;
  energyFresnelWidth: number;
  energyOuterGlowDiameter: number;
  energyOuterGlowMonotonic: boolean;
  energyMicroCoreDiameter: number;
  energyMicroCoreBlend: number;
  energySoftCoreAttenuation: number;
  energyMicroCoreBrightness: number;
  ordinarySurfaceMorph: number;
  ordinaryAtmosphereMorph: number;
  handoffDiameterRatio: number;
  representativeCarrierEdgeLeak: number;
  visible: boolean;
  disposed: boolean;
  depthOcclusionActive: boolean;
  depthActive: boolean;
  bodyBlend: number;
  coreBlend: number;
  detailBlend: number;
  glowBlend: number;
  ownerOpacity: number;
  bodyOpacity: number;
  coreOpacity: number;
  glowOpacity: number;
  worldDiameter: number;
  coreDiameter: number;
  glowDiameter: number;
  rotationDegrees: number;
  rotationPeriodSeconds: number;
  motionActive: boolean;
  representative: boolean;
  representativeRank: number;
  targetId: string;
  requestId?: string | number;
  hiddenReason: string;
  emissionNormalization: number;
  emissionCompression: string;
}

const unit = (value: number): number => Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
function smoother(value: number, low: number, high: number): number {
  const x = unit((value - low) / (high - low));
  if (x <= 1e-8) return 0;
  if (x >= 1 - 1e-8) return 1;
  return unit(x*x*x*(x*(x*6 - 15) + 10));
}
function randomFor(seed: string): () => number {
  let hash = 2166136261;
  for (const character of seed) { hash ^= character.codePointAt(0)!; hash = Math.imul(hash, 16777619); }
  return () => {
    hash += 0x6d2b79f5;
    let n = Math.imul(hash ^ (hash >>> 15), hash | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One accepted target, all resources borrowed. Attach .object directly to the host scene.
 * setVisual consumes the host camera/clock; it never changes camera, global exposure or solar.
 * Dispose this instance before releasing its asset lease with disposePaper03Assets().
 */
export function createPaper03InspectionVisual(assets: Paper03Assets) {
  if (!assets || assets.disposed || assets.schema !== 3 || !assets.bodyGeometry?.isBufferGeometry
    || !assets.bodyMaterial?.isMeshStandardMaterial || !(assets.bodyMatrix instanceof THREE.Matrix4)
    || !assets.bodyMaterial.emissiveMap?.isTexture || !assets.bodyMaterial.map?.isTexture
    || !assets.bodyMaterial.normalMap?.isTexture || !assets.bodyMaterial.roughnessMap?.isTexture
    || !Number.isFinite(assets.bodyRadius) || assets.bodyRadius <= 0) {
    throw new TypeError('createPaper03InspectionVisual requires live schema-3 assets from loadPaper03Assets().');
  }
  const object = new THREE.Group(); object.name = 'paper03-inspection-star'; object.visible = false;
  const axisRoot = new THREE.Group(); axisRoot.name = 'paper03-seeded-axis';
  const spinRoot = new THREE.Group(); spinRoot.name = 'paper03-longitude';
  const gltfRoot = new THREE.Group(); gltfRoot.name = 'paper03-gltf-yup-to-zup-once';
  gltfRoot.rotation.x = Math.PI / 2;
  object.add(axisRoot); axisRoot.add(spinRoot); spinRoot.add(gltfRoot);
  // ALL groups retain groupOrder=0. A high groupOrder would reorder the opaque
  // prepass after Solar04's opaque layer2 raw body (renderOrder=6).
  let config: Paper03InspectionVisualConfiguration | undefined;
  let disposed = false, hiddenReason = 'unconfigured';
  let projectedDiameter = 0, viewportRatio = 0, worldRadius = 0;
  let bodyBlend = 0, coreBlend = 0, detailBlend = 0, glowBlend = 0, ownerOpacity = 0;
  let compactDiameter = 0, depthActive = false, motionActive = false;
  let angle = 0, period = 90, lastClock: number | undefined;

  const bodyUniforms = {
    uPaper03Detail: { value: 0 },
    uPaper03RimWidth: { value: 0.06 },
  };
  const bodyMaterial = assets.bodyMaterial.clone();
  bodyMaterial.name = 'Paper03StarAuthoredEmission';
  bodyMaterial.transparent = true; bodyMaterial.opacity = 0;
  bodyMaterial.depthTest = true; bodyMaterial.depthWrite = false;
  bodyMaterial.side = THREE.FrontSide; bodyMaterial.forceSinglePass = true;
  bodyMaterial.blending = THREE.NormalBlending; bodyMaterial.toneMapped = false;
  bodyMaterial.alphaTest = 0; bodyMaterial.alphaHash = false;
  const normalScale = assets.bodyMaterial.normalScale.clone();
  bodyMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bodyUniforms);
    if (!shader.fragmentShader.includes('#include <opaque_fragment>')) {
      throw new Error('Paper03 requires Three standard opaque_fragment shader hook.');
    }
    shader.fragmentShader = /* glsl */ `
      uniform float uPaper03Detail, uPaper03RimWidth;
      ${paper03ColorGLSL}
      ${shader.fragmentShader}
    `.replace('#include <opaque_fragment>', /* glsl */ `
      vec3 paper03View = normalize(vViewPosition);
      float paper03Facing = max(dot(normalize(vNormal), paper03View), 0.0);
      float paper03Limb = 0.56 + 0.44 * pow(paper03Facing, 0.75);
      // All four embedded standard map chunks execute. Normal and roughness only
      // modulate microcontrast, so a normal map cannot turn emission into a lit moon.
      float paper03Micro = clamp(1.0 + 0.10 * uPaper03Detail *
        (dot(normal, paper03View) - paper03Facing), 0.97, 1.03);
      paper03Micro *= 1.0 + 0.025 * uPaper03Detail * (0.5 - roughnessFactor);
      float paper03Albedo = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 paper03Radiance = totalEmissiveRadiance * paper03Limb * paper03Micro
        * mix(1.0, 0.965 + 0.07 * paper03Albedo, uPaper03Detail);
      float paper03Rim = exp(-pow(paper03Facing / uPaper03RimWidth, 2.0));
      float paper03Filament = dot(totalEmissiveRadiance, vec3(0.2126, 0.7152, 0.0722));
      // A roughly one-CSS-pixel textured edge; no constant bright sphere shell.
      paper03Radiance += vec3(0.13, 0.33, 0.55) * paper03Rim
        * (0.20 + 0.80 * smoothstep(0.04, 0.7, paper03Filament)) * uPaper03Detail;
      outgoingLight = paper03Shoulder(paper03Radiance);
      #include <opaque_fragment>
    `);
  };
  bodyMaterial.customProgramCacheKey = () => 'paper03-schema3-bounded-hue-shoulder-v3';

  function borrowedMesh(name: string, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(assets.bodyGeometry, material);
    mesh.name = name; mesh.matrixAutoUpdate = false; mesh.matrix.copy(assets.bodyMatrix);
    mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
    return mesh;
  }
  const body = borrowedMesh('Paper03StarBody', bodyMaterial); body.renderOrder = 13;
  gltfRoot.add(body);
  const depthMaterial = new THREE.MeshBasicMaterial({
    name: 'Paper03StarDepthOnly', colorWrite: false, depthTest: true, depthWrite: true,
    depthFunc: THREE.LessEqualDepth, side: THREE.FrontSide, blending: THREE.NoBlending, toneMapped: false,
  });
  const depth = borrowedMesh('Paper03StarDepthPrepass', depthMaterial);
  depth.renderOrder = 0; depth.layers.enable(1); depth.layers.enable(2); gltfRoot.add(depth);

  const quad = new THREE.PlaneGeometry(2, 2);
  const coreMaterial = new THREE.ShaderMaterial({
    name: 'Paper03StarOwnershipCore', vertexShader: paper03ScreenVertex, fragmentShader: paper03CoreFragment,
    uniforms: {
      uViewport: { value: new THREE.Vector2(1, 1) }, uDiameter: { value: 0 },
      // A small cold-blue handoff point; NEVER used to normalize/recolor the body.
      uColor: { value: new THREE.Color().setRGB(0.16, 0.43, 0.78, THREE.LinearSRGBColorSpace) },
      uOpacity: { value: 0 }, uPointBlend: { value: 1 },
      uInverseProjection: { value: new THREE.Matrix4() }, uProjection: { value: new THREE.Matrix4() },
      uCenterView: { value: new THREE.Vector3() }, uWorldRadius: { value: 0.5 },
      uExpandedRadius: { value: 0.5 }, uOrthographic: { value: 0 },
    }, transparent: true, blending: THREE.NormalBlending, depthTest: true, depthWrite: false,
    depthFunc: THREE.LessDepth, toneMapped: false,
  });
  const core = new THREE.Mesh(quad, coreMaterial);
  core.name = 'Paper03StarOwnershipCore'; core.frustumCulled = false; core.renderOrder = 12;
  object.add(core);
  const glowMaterial = new THREE.ShaderMaterial({
    name: 'Paper03StarBoundedGlow', vertexShader: paper03ScreenVertex, fragmentShader: paper03GlowFragment,
    uniforms: {
      uViewport: { value: new THREE.Vector2(1, 1) }, uDiameter: { value: 0 },
      uColor: { value: new THREE.Color().setRGB(0.12, 0.34, 0.7, THREE.LinearSRGBColorSpace) },
      uOpacity: { value: 0 }, uBodyRadius: { value: 0.4 }, uFalloff: { value: 0.08 }, uNearBlend: { value: 0 },
    }, transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false,
    depthFunc: THREE.LessDepth, toneMapped: false,
  });
  const glow = new THREE.Mesh(quad, glowMaterial);
  glow.name = 'Paper03StarBoundedGlow'; glow.frustumCulled = false; glow.renderOrder = 9;
  object.add(glow);

  const centerWorld = new THREE.Vector3(), centerView = new THREE.Vector3(), clip = new THREE.Vector4();
  function hide(reason: string): void {
    object.visible = body.visible = depth.visible = core.visible = glow.visible = false;
    hiddenReason = reason; projectedDiameter = viewportRatio = worldRadius = 0;
    bodyBlend = coreBlend = detailBlend = glowBlend = ownerOpacity = 0;
    depthActive = motionActive = false; lastClock = undefined;
    bodyMaterial.opacity = coreMaterial.uniforms.uOpacity.value = glowMaterial.uniforms.uOpacity.value = 0;
    coreMaterial.uniforms.uDiameter.value = glowMaterial.uniforms.uDiameter.value = 0;
    bodyUniforms.uPaper03Detail.value = 0;
  }
  const originalRaycast = body.raycast;
  body.raycast = function (raycaster, intersections) {
    if (!disposed && !assets.disposed && object.visible && body.visible && ownerOpacity > 0) {
      originalRaycast.call(this, raycaster, intersections);
    }
  };
  function matching(frame: Paper03InspectionVisualFrame): boolean {
    if (!config) return false;
    if (frame.targetId !== undefined && frame.targetId !== config.paperId && frame.targetId !== config.canonicalId) return false;
    if (frame.requestId !== undefined && (config.requestId === undefined || String(frame.requestId) !== String(config.requestId))) return false;
    return true;
  }
  function animate(frame: Paper03InspectionVisualFrame): void {
    if (!Number.isFinite(frame.timeSeconds)) { lastClock = undefined; motionActive = false; return; }
    const delta = lastClock === undefined ? 0 : Math.max(0, frame.timeSeconds - lastClock);
    lastClock = frame.timeSeconds;
    const strength = unit(frame.motionStrength);
    motionActive = strength > 0;
    angle = (angle + delta * Math.PI * 2 / period * strength) % (Math.PI * 2);
    spinRoot.rotation.z = angle;
  }
  hide('unconfigured');

  return {
    object,
    /** A real GLB sphere, suitable for raycaster.intersectObject(hitObject, false). */
    hitObject: body,
    configure(configuration: Paper03InspectionVisualConfiguration): void {
      if (disposed || assets.disposed) { hide('disposed'); return; }
      if (!configuration.paperId) { config = undefined; hide('unconfigured'); return; }
      const identity = configuration.canonicalId || configuration.paperId;
      if (!config || identity !== (config.canonicalId || config.paperId)) {
        const random = randomFor(identity);
        angle = random() * Math.PI * 2; period = 60 + random() * 60;
        const longitude = random() * Math.PI * 2, tilt = 0.08 + random() * 0.30;
        axisRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(
          Math.sin(tilt) * Math.cos(longitude), Math.sin(tilt) * Math.sin(longitude), Math.cos(tilt),
        ));
        spinRoot.rotation.z = angle;
      }
      config = { ...configuration };
      object.userData.paperId = configuration.paperId;
      object.userData.canonicalId = identity;
      object.userData.requestId = configuration.requestId;
      hide('awaiting-owned-frame');
    },
    setVisual(frame: Paper03InspectionVisualFrame): void {
      if (disposed || assets.disposed) { hide('disposed'); return; }
      if (!config) { hide('unconfigured'); return; }
      if (!matching(frame)) { hide('target-mismatch'); return; }
      if (frame.journeyState === 'idle' || frame.journeyState === 'target-mismatch') { hide(frame.journeyState); return; }
      if (!frame.worldPosition || ![frame.worldPosition.x, frame.worldPosition.y, frame.worldPosition.z].every(Number.isFinite)) {
        hide('no-world-position'); return;
      }
      const alpha = unit(frame.inspectionBlend);
      if (alpha <= 0) { hide('owner-opacity-zero'); return; }
      const camera = frame.camera;
      if (!camera?.isCamera || !((camera as THREE.PerspectiveCamera).isPerspectiveCamera || (camera as THREE.OrthographicCamera).isOrthographicCamera)
        || !Number.isFinite(frame.viewportWidth) || !Number.isFinite(frame.viewportHeight)
        || frame.viewportWidth <= 0 || frame.viewportHeight <= 0 || !Number.isFinite(frame.worldDiameter) || frame.worldDiameter <= 0) {
        hide('invalid-projection'); return;
      }
      object.position.copy(frame.worldPosition);
      object.scale.setScalar(frame.worldDiameter / (assets.bodyRadius * 2));
      camera.updateWorldMatrix(true, false); object.updateWorldMatrix(true, false);
      centerWorld.setFromMatrixPosition(object.matrixWorld);
      centerView.copy(centerWorld).applyMatrix4(camera.matrixWorldInverse);
      worldRadius = assets.bodyRadius * object.matrixWorld.getMaxScaleOnAxis();
      const distance = -centerView.z;
      if (!Number.isFinite(worldRadius) || worldRadius <= 0 || distance <= 0
        || distance + worldRadius <= camera.near || distance - worldRadius >= camera.far
        || ((camera as THREE.PerspectiveCamera).isPerspectiveCamera && distance <= worldRadius)) {
        hide('outside-camera-depth'); return;
      }
      const perspective = Boolean((camera as THREE.PerspectiveCamera).isPerspectiveCamera);
      const denominator = perspective ? Math.sqrt((distance - worldRadius) * (distance + worldRadius)) : 1;
      projectedDiameter = worldRadius * Math.abs(camera.projectionMatrix.elements[5]) * frame.viewportHeight / denominator;
      if (!Number.isFinite(projectedDiameter) || projectedDiameter <= 0) { hide('invalid-projection'); return; }
      compactDiameter = Number.isFinite(frame.compactDiameter) ? Math.max(0, frame.compactDiameter) : 0;
      const coreDiameter = Math.max(THREE.MathUtils.clamp(compactDiameter, 1.8, 4), projectedDiameter);
      const nearBlend = smoother(projectedDiameter, 32, 160);
      const extension = THREE.MathUtils.clamp(projectedDiameter * 0.055, 7, 28);
      const glowDiameter = Math.max(9, coreDiameter + extension * 2);
      clip.set(centerView.x, centerView.y, centerView.z, 1).applyMatrix4(camera.projectionMatrix);
      if (!Number.isFinite(clip.w) || clip.w <= 0 || !Number.isFinite(clip.x) || !Number.isFinite(clip.y)
        || Math.abs(clip.x / clip.w) > 1 + glowDiameter / frame.viewportWidth
        || Math.abs(clip.y / clip.w) > 1 + glowDiameter / frame.viewportHeight) { hide('offscreen'); return; }
      ownerOpacity = alpha; hiddenReason = '';
      viewportRatio = projectedDiameter / frame.viewportHeight;
      bodyBlend = smoother(projectedDiameter, 8, 48); coreBlend = 1 - bodyBlend;
      detailBlend = nearBlend * unit(frame.compactLod); glowBlend = 1 - 0.25 * nearBlend;
      bodyMaterial.opacity = ownerOpacity * bodyBlend;
      bodyUniforms.uPaper03Detail.value = detailBlend;
      bodyUniforms.uPaper03RimWidth.value = THREE.MathUtils.clamp(Math.sqrt(4.4 / projectedDiameter), 0.018, 0.36);
      bodyMaterial.normalScale.copy(normalScale).multiplyScalar(0.08 + 0.24 * detailBlend);
      // Exact source-over handoff: final body=owner*b, core=owner*(1-b).
      // Simply setting both alphas to owner*blend would dim the midpoint; leaving
      // the core at full alpha would make the early flight/exit suddenly too bright.
      coreMaterial.uniforms.uOpacity.value = coreBlend > 0
        ? ownerOpacity * coreBlend / (1 - ownerOpacity * bodyBlend) : 0;
      coreMaterial.uniforms.uDiameter.value = coreDiameter;
      coreMaterial.uniforms.uPointBlend.value = 1 - smoother(projectedDiameter, 8, 36);
      coreMaterial.uniforms.uWorldRadius.value = worldRadius;
      coreMaterial.uniforms.uExpandedRadius.value = worldRadius * coreDiameter / projectedDiameter;
      coreMaterial.uniforms.uViewport.value.set(frame.viewportWidth, frame.viewportHeight);
      coreMaterial.uniforms.uCenterView.value.copy(centerView);
      coreMaterial.uniforms.uProjection.value.copy(camera.projectionMatrix);
      coreMaterial.uniforms.uInverseProjection.value.copy(camera.projectionMatrixInverse);
      coreMaterial.uniforms.uOrthographic.value = perspective ? 0 : 1;
      glowMaterial.uniforms.uOpacity.value = ownerOpacity * glowBlend * 0.65;
      glowMaterial.uniforms.uDiameter.value = glowDiameter;
      glowMaterial.uniforms.uViewport.value.set(frame.viewportWidth, frame.viewportHeight);
      glowMaterial.uniforms.uBodyRadius.value = projectedDiameter / glowDiameter;
      glowMaterial.uniforms.uFalloff.value = Math.max(1.5, extension * 0.33) * 2 / glowDiameter;
      glowMaterial.uniforms.uNearBlend.value = nearBlend;
      object.visible = true; body.visible = bodyBlend > 0; core.visible = coreBlend > 0; glow.visible = true;
      // Only the fully owned, almost opaque body may occlude another system.
      // The same prepass participates in main, host paper bloom and Solar04 raw passes.
      depthActive = ownerOpacity * bodyBlend >= 0.98;
      depth.visible = depthActive;
      coreMaterial.depthFunc = depthActive ? THREE.LessEqualDepth : THREE.LessDepth;
      animate(frame);
      object.updateMatrixWorld(true);
    },
    getVisualState(): Paper03InspectionVisualState {
      if (disposed || assets.disposed) hide('disposed');
      const visible = object.visible;
      const coreDiameter = visible ? coreMaterial.uniforms.uDiameter.value as number : 0;
      const glowDiameter = visible ? glowMaterial.uniforms.uDiameter.value as number : 0;
      return {
        visualType: 'paper03-star', projectedDiameter, viewportRatio,
        drawCalls: visible ? Number(body.visible) + Number(core.visible) + Number(depth.visible) + Number(glow.visible) : 0,
        bloomDrawCalls: 0, energyDetailBlend: detailBlend, energyBloomOpacity: 0, energyWispCount: 0,
        energyCarrierScale: 1, energyCloseupCompactness: smoother(projectedDiameter, 120, 260),
        energyVisibleRadius: visible ? 0.5 : 0, energyBodyCoreDiameter: projectedDiameter,
        energyBodyCoreBlend: bodyBlend, energyFresnelWidth: visible && detailBlend > 0 ? 1.1 : 0,
        energyOuterGlowDiameter: glowDiameter, energyOuterGlowMonotonic: true,
        energyMicroCoreDiameter: coreDiameter, energyMicroCoreBlend: coreBlend,
        energySoftCoreAttenuation: 1, energyMicroCoreBrightness: ownerOpacity * coreBlend,
        ordinarySurfaceMorph: detailBlend, ordinaryAtmosphereMorph: 0,
        handoffDiameterRatio: compactDiameter > 0 && visible ? coreDiameter / compactDiameter : 1,
        representativeCarrierEdgeLeak: 0, visible, disposed: disposed || assets.disposed,
        depthOcclusionActive: visible && depthActive, depthActive: visible && depthActive,
        bodyBlend, coreBlend, detailBlend, glowBlend, ownerOpacity,
        bodyOpacity: bodyMaterial.opacity, coreOpacity: coreMaterial.uniforms.uOpacity.value as number,
        glowOpacity: glowMaterial.uniforms.uOpacity.value as number,
        worldDiameter: worldRadius * 2, coreDiameter, glowDiameter,
        rotationDegrees: angle * 180 / Math.PI, rotationPeriodSeconds: period, motionActive,
        representative: Boolean(config?.representative), representativeRank: config?.representativeRank ?? 0,
        targetId: config?.canonicalId || config?.paperId || '', requestId: config?.requestId, hiddenReason,
        emissionNormalization: 1, emissionCompression: 'luminance-scalar-and-hue-preserving-0.97-gamut-shoulder',
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true; hide('disposed');
      bodyMaterial.onBeforeCompile = () => {}; body.raycast = () => {};
      bodyMaterial.dispose(); depthMaterial.dispose(); coreMaterial.dispose(); glowMaterial.dispose(); quad.dispose();
      object.removeFromParent(); gltfRoot.clear(); spinRoot.clear(); axisRoot.clear(); object.clear();
      // No shared geometry, source material, map, or asset lease is disposed here.
    },
  };
}
