export type GalaxyDetailedAssetMode = "native" | "blender-r0";

/** Scientific map and Agent closeups borrow the same authored star visuals. */
export const GALAXY_SHARED_CLOSEUP_ASSET_MODE: GalaxyDetailedAssetMode = "blender-r0";

export type GalaxyDetailedAssetStatus =
  | "disabled"
  | "idle"
  | "loading"
  | "ready"
  | "fallback"
  | "disposed";

export type GalaxyDetailedAssetDiagnostics = {
  mode: GalaxyDetailedAssetMode;
  paperStatus: GalaxyDetailedAssetStatus;
  solarStatus: GalaxyDetailedAssetStatus;
  paperLoadMs: number;
  solarLoadMs: number;
  paperOwnerId: string;
  solarOwnerId: string;
  paperRequestSequence: number;
  solarRequestSequence: number;
  paperDrawCalls: number;
  paperBloomDrawCalls: number;
  solarDrawCalls: number;
  solarBloomDrawCalls: number;
  geometryDelta: number;
  textureDelta: number;
  fallbackReason: string;
  released: boolean;
};

export function resolveGalaxyDetailedAssetMode(
  queryValue: string | null | undefined,
  fallback: GalaxyDetailedAssetMode = "native",
): GalaxyDetailedAssetMode {
  return queryValue === "native" || queryValue === "blender-r0"
    ? queryValue
    : fallback;
}
