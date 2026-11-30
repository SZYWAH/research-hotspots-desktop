import * as THREE from "three";
import { createNebulaCloudDescriptors } from "./nebulaDensityField.ts";
import type { GalaxyBirthMorphologyDescriptor } from "../../lib/galaxyBirthArtisticLayout";

export type GalaxyBirthNebulaStatus = "idle" | "loading" | "ready" | "fallback" | "disposed";
export type GalaxyBirthNebulaDiagnostics = {
  status: GalaxyBirthNebulaStatus;
  generation: number;
  instanceCount: number;
  geometryCount: number;
  materialCount: number;
  textureCount: number;
  textureBytesEstimate: number;
  loadMs: number;
  fallbackReason: string;
  released: boolean;
  semantic: "ambient-non-semantic";
};
export type GalaxyBirthNebulaFrame = {
  /** Host's paused/capped visual clock, never wall time. */
  timeSeconds: number;
  camera: THREE.Camera;
  condensation: number;
  intensity?: number;
  reducedMotion?: boolean;
};
export type GalaxyBirthNebulaOptions = {
  /** Gate A is opt-in. Existing callers retain the approved legacy density field. */
  direction?: "legacy" | "local-filaments";
  onState?: (state: GalaxyBirthNebulaDiagnostics) => void;
  textureUrls?: [string, string];
  /** Test seam; the production owner always uses the same two shared atlases. */
  loadTexture?: (url: string) => Promise<THREE.Texture>;
};

const VERTEX = `
attribute float cloudTile;
attribute float cloudAtlas;
attribute float cloudPhase;
varying vec2 vUv;
varying float vTile;
varying float vAtlas;
varying float vPhase;
void main() {
  vUv = uv; vTile = cloudTile; vAtlas = cloudAtlas; vPhase = cloudPhase;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = `
precision highp float;
#define SIDERA_GALAXY_BIRTH_NEBULA_SHADER 1
uniform sampler2D atlasA;
uniform sampler2D atlasB;
uniform float intensity;
uniform float condensation;
uniform float visualTime;
varying vec2 vUv;
varying float vTile;
varying float vAtlas;
varying float vPhase;
void main() {
  // Atlas edges are transparent and sampling remains inside its tile through all mips.
  vec2 tileOrigin = vec2(mod(vTile, 2.0), floor(vTile / 2.0)) * 0.5;
  vec2 uv = tileOrigin + (clamp(vUv, 0.006, 0.994) * 0.5);
  vec4 field = vAtlas < 0.5 ? texture2D(atlasA, uv) : texture2D(atlasB, uv);
  float density = clamp(field.r * 2.8, 0.0, 1.0);
  float filament = clamp(field.g * 3.5, 0.0, 1.0);
  float darkLane = clamp(field.b * 1.8, 0.0, 0.85);
  float localClearing = smoothstep(0.28, 0.86, density) * condensation * 0.65;
  float alpha = field.a * (0.18 + density * 0.30) * intensity * (1.0 - localClearing);
  if (alpha < 0.002) discard;
  vec3 deepBlue = vec3(0.075, 0.13, 0.32);
  vec3 violet = vec3(0.28, 0.12, 0.43);
  vec3 blueRim = vec3(0.29, 0.47, 0.76);
  vec3 warmRim = vec3(0.72, 0.36, 0.22);
  float colorPatch = 0.5 + 0.5 * sin(vPhase * 0.8 + vUv.x * 2.0);
  vec3 gas = mix(deepBlue, violet, colorPatch * 0.58);
  gas = mix(gas, blueRim, filament * 0.7);
  // Warm edge is limited to a subset of high-frequency filaments, never rainbow clouds.
  gas = mix(gas, warmRim, filament * smoothstep(0.82, 1.0, colorPatch) * 0.28);
  gas *= (0.58 + density * 0.85) * (1.0 - darkLane * 0.65);
  gl_FragColor = vec4(gas, alpha);
  #include <colorspace_fragment>
}`;

/** One Canvas-scoped cloud owner. No renderer, camera, loop or timer is created here. */
export function createGalaxyBirthNebulaLayer(options: GalaxyBirthNebulaOptions = {}) {
  const localFilaments = options.direction === "local-filaments";
  const instanceCapacity = localFilaments ? 12 : 24;
  const descriptors = localFilaments ? [] : createNebulaCloudDescriptors();
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 1);
  const tile = new THREE.InstancedBufferAttribute(new Float32Array(instanceCapacity), 1);
  const atlas = new THREE.InstancedBufferAttribute(new Float32Array(instanceCapacity), 1);
  const phase = new THREE.InstancedBufferAttribute(new Float32Array(instanceCapacity), 1);
  geometry.setAttribute("cloudTile", tile);
  geometry.setAttribute("cloudAtlas", atlas);
  geometry.setAttribute("cloudPhase", phase);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      atlasA: { value: null }, atlasB: { value: null }, intensity: { value: 1 },
      condensation: { value: 0 }, visualTime: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const object = new THREE.InstancedMesh(geometry, material, instanceCapacity);
  object.count = descriptors.length;
  object.name = "galaxy-birth-nebula-ambient-non-semantic";
  object.frustumCulled = false;
  object.visible = false;
  object.renderOrder = -5;
  object.raycast = () => undefined;
  object.layers.set(0);
  const urls: [string, string] = options.textureUrls ?? [
    new URL("./assets/nebula-atlas-a.png", import.meta.url).href,
    new URL("./assets/nebula-atlas-b.png", import.meta.url).href,
  ];
  const loader = new THREE.TextureLoader();
  const loadTexture = options.loadTexture ?? ((url: string) => loader.loadAsync(url));
  let status: GalaxyBirthNebulaStatus = "idle";
  let generation = 0;
  let textures: THREE.Texture[] = [];
  let pending: Promise<boolean> | null = null;
  let disposed = false;
  let loadMs = 0;
  let fallbackReason = "";
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const matrix = new THREE.Matrix4();
  const worldPosition = new THREE.Vector3();
  const order = descriptors.map((descriptor) => ({ descriptor, depth: 0 }));

  /** Gate A local cloud accents follow existing real centers; never central smoke. */
  function setLocalCatalog(catalog: readonly GalaxyBirthMorphologyDescriptor[]) {
    if (disposed || !localFilaments) return;
    const visible = [...catalog].filter((entry) => entry.radius > 0 && entry.paperCount > 0
      && [entry.radius, entry.center.x, entry.center.y, entry.center.z,
        entry.basisX.x, entry.basisX.y, entry.basisX.z,
        entry.basisY.x, entry.basisY.y, entry.basisY.z,
        entry.normal.x, entry.normal.y, entry.normal.z].every(Number.isFinite))
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || b.paperCount - a.paperCount
        || a.hotspotId.localeCompare(b.hotspotId)).slice(0, 6);
    descriptors.length = 0;
    for (let index = 0; index < visible.length; index += 1) {
      const entry = visible[index];
      const radius = entry.radius * 0.0047;
      const basis = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(entry.basisX.x, entry.basisX.y, entry.basisX.z),
        new THREE.Vector3(entry.basisY.x, entry.basisY.y, entry.basisY.z),
        new THREE.Vector3(entry.normal.x, entry.normal.y, entry.normal.z),
      );
      const rotation = new THREE.Euler().setFromRotationMatrix(basis);
      for (let side = 0; side < 2; side += 1) {
        const direction = side === 0 ? -1 : 1;
        const offsetX = direction * radius * 0.34;
        const offsetY = direction * radius * 0.18;
        const offsetZ = direction * radius * 0.06;
        descriptors.push({
          id: index * 2 + side,
          position: [entry.center.x * 0.0047 + entry.basisX.x * offsetX + entry.basisY.x * offsetY + entry.normal.x * offsetZ,
            entry.center.y * 0.0047 + entry.basisX.y * offsetX + entry.basisY.y * offsetY + entry.normal.y * offsetZ,
            entry.center.z * 0.0047 + entry.basisX.z * offsetX + entry.basisY.z * offsetY + entry.normal.z * offsetZ],
          rotation: [rotation.x, rotation.y, rotation.z],
          scale: [radius * 1.25, radius * 0.52, 1],
          atlas: index % 2,
          tile: (index + side) % 4,
          phase: entry.armPhase + side * Math.PI,
        });
      }
    }
    order.length = 0;
    order.push(...descriptors.map((descriptor) => ({ descriptor, depth: 0 })));
    object.count = descriptors.length;
    object.visible = status === "ready" && descriptors.length > 0;
  }

  function diagnostics(): GalaxyBirthNebulaDiagnostics {
    return {
      status, generation, instanceCount: disposed ? 0 : descriptors.length,
      geometryCount: disposed ? 0 : 1, materialCount: disposed ? 0 : 1,
      textureCount: textures.length,
      textureBytesEstimate: textures.reduce((sum, texture) => {
        const image = texture.image as { width?: number; height?: number } | undefined;
        return sum + Math.ceil((image?.width ?? 0) * (image?.height ?? 0) * 4 * 4 / 3);
      }, 0),
      loadMs, fallbackReason, released: disposed, semantic: "ambient-non-semantic",
    };
  }
  function publish() { options.onState?.(diagnostics()); }
  function releaseTextures() {
    for (const texture of textures) texture.dispose();
    textures = [];
    material.uniforms.atlasA.value = null;
    material.uniforms.atlasB.value = null;
  }
  function load(): Promise<boolean> {
    if (disposed) return Promise.resolve(false);
    if (status === "ready") return Promise.resolve(true);
    if (pending) return pending;
    const ownGeneration = ++generation;
    const started = performance.now();
    status = "loading";
    fallbackReason = "";
    publish();
    pending = (async () => {
      const results = await Promise.allSettled(urls.map((url) => Promise.resolve().then(() => loadTexture(url))));
      const loaded = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const failure = results.find((result) => result.status === "rejected");
      if (disposed || ownGeneration !== generation || failure) {
        for (const texture of loaded) texture.dispose();
        if (!disposed && ownGeneration === generation) {
          status = "fallback";
          fallbackReason = failure?.status === "rejected" ? String(failure.reason) : "superseded";
          object.visible = false;
          loadMs = performance.now() - started;
          publish();
        }
        return false;
      }
      textures = loaded;
      for (const texture of textures) {
        texture.colorSpace = THREE.NoColorSpace;
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.needsUpdate = true;
      }
      material.uniforms.atlasA.value = textures[0];
      material.uniforms.atlasB.value = textures[1];
      material.needsUpdate = true;
      object.visible = descriptors.length > 0;
      status = "ready";
      loadMs = performance.now() - started;
      publish();
      return true;
    })().finally(() => { if (ownGeneration === generation) pending = null; });
    return pending;
  }

  function update(frame: GalaxyBirthNebulaFrame) {
    if (disposed) return;
    const time = frame.reducedMotion || localFilaments ? 0 : Math.max(0, frame.timeSeconds);
    material.uniforms.visualTime.value = time;
    material.uniforms.condensation.value = THREE.MathUtils.clamp(frame.condensation, 0, 1);
    material.uniforms.intensity.value = THREE.MathUtils.clamp(frame.intensity ?? 1, 0, 1.8);
    frame.camera.updateWorldMatrix(true, false);
    object.updateWorldMatrix(true, false);
    for (const item of order) {
      worldPosition.fromArray(item.descriptor.position).applyMatrix4(object.matrixWorld).applyMatrix4(frame.camera.matrixWorldInverse);
      item.depth = -worldPosition.z;
    }
    // Keep tile identity with each sorted instance. Depth changes never assign data identities.
    order.sort((a, b) => b.depth - a.depth || a.descriptor.id - b.descriptor.id);
    for (let index = 0; index < order.length; index += 1) {
      const descriptor = order[index].descriptor;
      position.fromArray(descriptor.position);
      if (!localFilaments) {
        position.y += Math.sin(time * 0.075 + descriptor.phase) * 0.007;
        position.z += Math.cos(time * 0.053 + descriptor.phase) * 0.005;
      }
      euler.set(...descriptor.rotation);
      quaternion.setFromEuler(euler);
      scale.fromArray(descriptor.scale);
      matrix.compose(position, quaternion, scale);
      object.setMatrixAt(index, matrix);
      tile.setX(index, descriptor.tile);
      atlas.setX(index, descriptor.atlas);
      phase.setX(index, descriptor.phase);
    }
    object.instanceMatrix.needsUpdate = true;
    tile.needsUpdate = atlas.needsUpdate = phase.needsUpdate = true;
  }
  function fail(reason: string) {
    if (disposed) return;
    generation += 1;
    pending = null;
    releaseTextures();
    status = "fallback";
    fallbackReason = reason;
    object.visible = false;
    publish();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    generation += 1;
    pending = null;
    status = "disposed";
    object.visible = false;
    object.removeFromParent();
    releaseTextures();
    geometry.dispose();
    material.dispose();
    object.dispose();
    publish();
  }
  return { object, load, update, setLocalCatalog, fail, diagnostics, dispose };
}
