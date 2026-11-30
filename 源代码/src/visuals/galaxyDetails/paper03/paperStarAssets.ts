import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const PAPER03_ASSET_SCHEMA = 3 as const;
export const PAPER03_ASSET_URL = new URL('./assets/paper-star.glb', import.meta.url).href;

/** A per-caller lease. Geometry, material and images are cached and shared read-only. */
export interface Paper03Assets {
  readonly schema: 3;
  readonly schemaVersion: 3;
  readonly sourceUrl: string;
  readonly bodyGeometry: THREE.BufferGeometry;
  readonly bodyMaterial: THREE.MeshStandardMaterial;
  /** Centered glTF Y-up. The visual performs the one Y-up -> Z-up conversion. */
  readonly bodyMatrix: THREE.Matrix4;
  readonly bodyRadius: number;
  readonly textureWidth: number;
  readonly textureHeight: number;
  readonly emissionNormalization: 1;
  readonly coordinateSystem: 'gltf-y-up';
  readonly disposed: boolean;
}

type SharedAssets = Omit<Paper03Assets, 'disposed'>;
type Resource = THREE.BufferGeometry | THREE.Material | THREE.Texture;
const textureSlots = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap',
  'aoMap', 'alphaMap', 'bumpMap', 'displacementMap', 'lightMap', 'envMap'] as const;

function resourceRegistry() {
  const resources = new Set<Resource>();
  const released = new WeakSet<Resource>();
  const closed = new WeakSet<object>();
  let disposed = false;
  function release(resource: Resource): void {
    if (released.has(resource)) return;
    released.add(resource);
    resource.dispose();
    if (resource instanceof THREE.Texture) {
      const image = resource.source?.data as { close?: () => void } | undefined;
      if (image && typeof image.close === 'function' && !closed.has(image)) {
        closed.add(image);
        image.close();
      }
    }
  }
  function remember(resource: Resource): void {
    if (disposed) release(resource);
    else resources.add(resource);
  }
  function track(value: unknown): unknown {
    if (Array.isArray(value)) value.forEach(track);
    else if (value instanceof THREE.Texture || value instanceof THREE.BufferGeometry) remember(value);
    else if (value instanceof THREE.Material) {
      const material = value as unknown as Record<string, unknown>;
      for (const slot of textureSlots) track(material[slot]);
      remember(value);
    } else if (value instanceof THREE.Object3D) {
      value.traverse((node) => {
        const mesh = node as THREE.Mesh;
        track(mesh.geometry); track(mesh.material);
      });
    } else if (value && typeof value === 'object' && 'close' in value) {
      // ImageBitmap dependencies can finish after the parent GLTF has failed.
      const image = value as { close?: () => void };
      if (disposed && typeof image.close === 'function' && !closed.has(image)) {
        closed.add(image); image.close();
      }
    }
    return value;
  }
  return {
    track,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const resource of resources) release(resource);
      resources.clear();
    },
  };
}

type Registry = ReturnType<typeof resourceRegistry>;
interface CacheEntry { promise: Promise<SharedAssets>; registry: Registry; leases: number }
let cache: CacheEntry | undefined;
const leases = new WeakMap<Paper03Assets, () => void>();

async function readAssets(registry: Registry): Promise<SharedAssets> {
  const loader = new GLTFLoader();
  loader.register((parser) => {
    // Track fulfilled sibling dependencies even after another dependency rejects.
    const methods = parser as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ['getDependency', 'loadGeometries', 'loadImageSource']) {
      const original = methods[name];
      if (typeof original !== 'function') continue;
      methods[name] = function (...args: unknown[]) {
        return Promise.resolve(original.apply(parser, args)).then(registry.track);
      };
    }
    return { name: 'PAPER03_shared_resource_ownership' };
  });
  const gltf = await loader.loadAsync(PAPER03_ASSET_URL);
  gltf.scenes.forEach(registry.track);
  const json = gltf.parser.json;
  const images = json.images as Array<{ bufferView?: number; uri?: string }> | undefined;
  if (!images || images.length !== 4 || images.some((image) => !Number.isInteger(image.bufferView) || image.uri !== undefined)) {
    throw new Error('Paper03 requires exactly four embedded GLB images, without image URLs.');
  }
  const buffers = json.buffers as Array<{ uri?: string }> | undefined;
  if (!buffers || buffers.some((buffer) => buffer.uri !== undefined)) {
    throw new Error('Paper03 GLB geometry must also be embedded.');
  }
  gltf.scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((node) => { if ((node as THREE.Mesh).isMesh) meshes.push(node as THREE.Mesh); });
  if (meshes.length !== 1 || meshes[0].name !== 'PaperStarBody') {
    throw new Error('Paper03 requires exactly one mesh named PaperStarBody.');
  }
  const body = meshes[0];
  // The generated sidecar declares schema 3; no second network request is needed.
  // Honor an embedded schema declaration too when the exporter supplies one.
  for (const extras of [json.asset?.extras, gltf.scene.userData, body.userData]) {
    if (extras?.schemaVersion !== undefined && extras.schemaVersion !== PAPER03_ASSET_SCHEMA) {
      throw new Error('Paper03 requires asset schemaVersion 3.');
    }
  }
  const material = body.material;
  const geometry = body.geometry;
  if ((body as THREE.SkinnedMesh).isSkinnedMesh || geometry.morphAttributes.position?.length
    || Array.isArray(material) || !(material instanceof THREE.MeshStandardMaterial)) {
    throw new Error('PaperStarBody must be static with one MeshStandardMaterial.');
  }
  for (const slot of ['map', 'emissiveMap', 'normalMap', 'roughnessMap'] as const) {
    if (!material[slot]?.isTexture || !material[slot]?.source?.data) {
      throw new Error(`PaperStarBody is missing its decoded embedded ${slot}; no substitute is created.`);
    }
  }
  if (material.normalMapType !== THREE.TangentSpaceNormalMap) {
    throw new Error('PaperStarBody normalMap must use tangent space.');
  }
  if (![material.emissive.r, material.emissive.g, material.emissive.b, material.emissiveIntensity].every(Number.isFinite)
    || Math.min(material.emissive.r, material.emissive.g, material.emissive.b) < 0
    || material.emissive.r + material.emissive.g + material.emissive.b <= 0 || material.emissiveIntensity <= 0) {
    throw new Error('PaperStarBody must have finite, nonzero embedded emission.');
  }
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position?.count || !normal || !geometry.getAttribute('uv')) {
    throw new Error('PaperStarBody requires position, smooth normal and UV attributes.');
  }
  const bodyMatrix = body.matrixWorld.clone();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(bodyMatrix);
  const point = new THREE.Vector3(), direction = new THREE.Vector3();
  const bounds = new THREE.Box3();
  let minimumRadius = Infinity, maximumRadius = 0, minimumNormalDot = 1;
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i).applyMatrix4(bodyMatrix);
    if (![point.x, point.y, point.z].every(Number.isFinite)) throw new Error('PaperStarBody contains a non-finite vertex.');
    bounds.expandByPoint(point);
    const radius = point.length();
    minimumRadius = Math.min(minimumRadius, radius); maximumRadius = Math.max(maximumRadius, radius);
    direction.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
    minimumNormalDot = Math.min(minimumNormalDot, direction.dot(point) / Math.max(radius, 1e-12));
  }
  const span = bounds.getSize(new THREE.Vector3());
  if (minimumRadius < 0.49 || maximumRadius > 0.51 || bounds.getCenter(point).length() > 0.005
    || Math.min(span.x, span.y, span.z) < 0.98 || Math.max(span.x, span.y, span.z) > 1.02
    || !Number.isFinite(minimumNormalDot) || minimumNormalDot < 0.95) {
    throw new Error('PaperStarBody must be a centered, smoothly shaded radius-0.5 sphere in glTF Y-up.');
  }
  material.map!.colorSpace = material.emissiveMap!.colorSpace = THREE.SRGBColorSpace;
  material.normalMap!.colorSpace = material.roughnessMap!.colorSpace = THREE.NoColorSpace;
  for (const texture of new Set([material.map!, material.emissiveMap!, material.normalMap!, material.roughnessMap!])) {
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
  }
  material.toneMapped = false;
  const image = material.emissiveMap!.source.data as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
  const textureWidth = image.width || image.naturalWidth || 0;
  const textureHeight = image.height || image.naturalHeight || 0;
  if (textureWidth < 1 || textureHeight < 1) throw new Error('Paper03 embedded emission image is not decoded.');
  return {
    schema: PAPER03_ASSET_SCHEMA, schemaVersion: PAPER03_ASSET_SCHEMA, sourceUrl: PAPER03_ASSET_URL,
    bodyGeometry: geometry, bodyMaterial: material, bodyMatrix, bodyRadius: maximumRadius,
    textureWidth, textureHeight, emissionNormalization: 1, coordinateSystem: 'gltf-y-up',
  };
}

/**
 * Concurrent callers share one asynchronous GLB decode and GPU resources, each with an
 * idempotent lease. A rejection clears the cache for an explicit later retry. No canvas,
 * renderer, image averaging/exposure normalization, fallback, RAF or timer is created.
 */
export async function loadPaper03Assets(): Promise<Paper03Assets> {
  if (!cache) {
    const registry = resourceRegistry();
    const entry: CacheEntry = { registry, leases: 0, promise: readAssets(registry) };
    cache = entry;
  }
  const entry = cache;
  entry.leases += 1;
  try {
    const shared = await entry.promise;
    let disposed = false;
    const assets: Paper03Assets = { ...shared, get disposed() { return disposed; } };
    leases.set(assets, () => {
      if (disposed) return;
      disposed = true;
      entry.leases -= 1;
      if (entry.leases === 0) {
        if (cache === entry) cache = undefined;
        entry.registry.dispose();
      }
    });
    return assets;
  } catch (cause) {
    entry.leases -= 1;
    entry.registry.dispose();
    if (cache === entry) cache = undefined;
    throw new Error(`Could not load Paper03 assets from ${PAPER03_ASSET_URL}: ${String(cause)}`, { cause });
  }
}

/** Dispose borrowing visuals first. Releasing one lease never invalidates another caller. */
export function disposePaper03Assets(assets: Paper03Assets | null | undefined): void {
  if (!assets) return;
  leases.get(assets)?.();
  leases.delete(assets);
}
