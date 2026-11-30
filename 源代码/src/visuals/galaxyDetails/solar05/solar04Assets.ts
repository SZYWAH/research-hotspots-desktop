import * as THREE from "three";

export type Solar04Vector = readonly [number, number, number];

export interface Solar04Region {
  readonly id: string;
  readonly center: Solar04Vector;
  readonly footpoints: readonly [Solar04Vector, Solar04Vector];
  readonly strength: number;
  readonly radius: number;
  readonly prominenceHeight: number;
  readonly axis: Solar04Vector;
}

/** Shared, borrowed by stars; only the Canvas asset owner releases these textures. */
export interface Solar04Assets {
  readonly surface: THREE.Texture;
  readonly activity: THREE.Texture;
  readonly regions: readonly Solar04Region[];
}

const surfaceUrl = new URL("./assets/surface-fields.png", import.meta.url).href;
const activityUrl = new URL("./assets/activity-fields.png", import.meta.url).href;
const regionsUrl = new URL("./assets/activity.json", import.meta.url).href;

interface SharedLoad {
  owners: number;
  released: boolean;
  controller: AbortController;
  textures: Set<THREE.Texture>;
  promise?: Promise<Solar04Assets>;
}

let current: SharedLoad | undefined;
const assetOwners = new WeakMap<Solar04Assets, SharedLoad>();

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number`);
  }
  return value;
}

function vector(value: unknown, label: string, surfacePoint = false): Solar04Vector {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new TypeError(`${label} must contain three coordinates`);
  }
  const result: Solar04Vector = [
    finite(value[0], `${label}.x`),
    finite(value[1], `${label}.y`),
    finite(value[2], `${label}.z`),
  ];
  const length = Math.hypot(...result);
  if (length < 1e-8 || (surfacePoint && Math.abs(length - 0.5) > 1e-5)) {
    throw new TypeError(`${label} has an invalid Solar04 radius`);
  }
  return Object.freeze(result);
}

function parseRegions(value: unknown): readonly Solar04Region[] {
  const data = record(value, "Solar04 activity data");
  if (data.schema !== "solar03-activity-v1" || data.coordinateSystem !== "Blender Z-up"
    || !Array.isArray(data.regions) || data.regions.length !== 4) {
    throw new TypeError("Solar04 requires solar03-activity-v1, Blender Z-up and four regions");
  }
  return Object.freeze(data.regions.map((value: unknown, index: number): Solar04Region => {
    const item = record(value, `regions[${index}]`);
    if (!Array.isArray(item.footpoints) || item.footpoints.length !== 2) {
      throw new TypeError(`regions[${index}] requires two footpoints`);
    }
    const feet: [Solar04Vector, Solar04Vector] = [
      vector(item.footpoints[0], `regions[${index}].footpoints[0]`, true),
      vector(item.footpoints[1], `regions[${index}].footpoints[1]`, true),
    ];
    if (new THREE.Vector3(...feet[0]).distanceToSquared(new THREE.Vector3(...feet[1])) < 1e-8) {
      throw new TypeError(`regions[${index}] footpoints must be distinct`);
    }
    const radius = finite(item.radius, "region radius");
    if (radius <= 0) throw new TypeError("Solar04 region radius must be positive");
    return Object.freeze({
      id: typeof item.id === "string" ? item.id : `AR${index + 1}`,
      center: vector(item.center, "region center", true),
      footpoints: Object.freeze(feet),
      strength: THREE.MathUtils.clamp(finite(item.strength, "region strength"), 0, 2),
      radius,
      prominenceHeight: THREE.MathUtils.clamp(finite(item.prominenceHeight, "prominence height"), 0.06, 0.14),
      axis: vector(item.axis, "region axis"),
    });
  }));
}

function release(entry: SharedLoad): void {
  if (entry.released) return;
  entry.released = true;
  entry.controller.abort();
  entry.textures.forEach((texture) => texture.dispose());
  entry.textures.clear();
  if (current === entry) current = undefined;
}

function ensureLive(entry: SharedLoad): void {
  if (entry.released) throw new DOMException("Solar04 assets were released during loading", "AbortError");
}

async function loadTexture(entry: SharedLoad, url: string): Promise<THREE.Texture> {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  // TextureLoader cannot be aborted; clean up every image arriving after release/failure.
  if (entry.released) {
    texture.dispose();
    ensureLive(entry);
  }
  entry.textures.add(texture);
  const image = texture.image as { width?: number; height?: number } | undefined;
  if (image?.width !== 4096 || image.height !== 2048) {
    throw new Error("Solar04 requires 4096 × 2048 data textures");
  }
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = true;
  texture.needsUpdate = true;
  return texture;
}

async function initialize(entry: SharedLoad): Promise<Solar04Assets> {
  try {
    const regionsPromise = fetch(regionsUrl, { signal: entry.controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error(`Solar04 activity data: HTTP ${response.status}`);
      return parseRegions(await response.json());
    });
    const [surface, activity, regions] = await Promise.all([
      loadTexture(entry, surfaceUrl), loadTexture(entry, activityUrl), regionsPromise,
    ]);
    ensureLive(entry);
    const assets: Solar04Assets = Object.freeze({ surface, activity, regions });
    assetOwners.set(assets, entry);
    return assets;
  } catch (error) {
    release(entry);
    throw error;
  }
}

/** Each call acquires one Canvas reference, including calls made while loading. */
export function loadSolar04Assets(): Promise<Solar04Assets> {
  if (!current) {
    const entry: SharedLoad = {
      owners: 0,
      released: false,
      controller: new AbortController(),
      textures: new Set(),
    };
    current = entry;
    entry.promise = initialize(entry);
  }
  current.owners += 1;
  return current.promise!;
}

/**
 * Balance each load exactly once. No argument also cancels a pending acquisition.
 * Prefer the resolved assets argument in late callbacks, so an old Canvas cannot
 * release a newer load generation. Star.dispose() intentionally does not call this.
 */
export function disposeSolar04Assets(assets?: Solar04Assets): void {
  const entry = assets ? assetOwners.get(assets) : current;
  if (!entry || entry.released) return;
  entry.owners = Math.max(0, entry.owners - 1);
  if (entry.owners === 0) release(entry);
}
