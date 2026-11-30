/** DEV Gate A visibility only. This never changes the source V20 geometry. */
export type GalaxyBirthOrganicReviewFocus =
  | Readonly<{ mode: "global" }>
  | Readonly<{ mode: "hotspot"; hotspotId: string }>;

export const GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS: GalaxyBirthOrganicReviewFocus = Object.freeze({ mode: "global" });

export function normalizeGalaxyBirthOrganicReviewFocus(
  focus: GalaxyBirthOrganicReviewFocus,
  hotspotIds: ReadonlySet<string> | ReadonlyMap<string, unknown>,
): GalaxyBirthOrganicReviewFocus {
  return focus.mode === "hotspot" && hotspotIds.has(focus.hotspotId)
    ? focus : GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS;
}

/** Global shows no paper entities; local shows only the selected hotspot's papers. */
export function galaxyBirthOrganicPaperEligible(
  paperHotspotId: string | undefined,
  focus: GalaxyBirthOrganicReviewFocus,
): boolean {
  return focus.mode === "hotspot" && paperHotspotId === focus.hotspotId;
}

/** A deliberately weak, bounded encoding of the complete real membership count. */
export function galaxyBirthOrganicHotspotStyle(
  paperCount: number,
  minimumPaperCount: number,
  maximumPaperCount: number,
) {
  const low = Math.log1p(Math.max(0, minimumPaperCount));
  const high = Math.log1p(Math.max(0, maximumPaperCount));
  const value = Math.log1p(Math.max(0, paperCount));
  const rank = high > low ? Math.max(0, Math.min(1, (value - low) / (high - low))) : 0.5;
  return {
    carrierDiameterCss: 8.5 + rank * 2.5,
    coreIntensity: 0.73 + rank * 0.12,
    haloStrength: 0.06 + rank * 0.05,
  } as const;
}

/** Screen-space diagnostic only: catalog identity is not the same as visual separation. */
export function measureGalaxyBirthOrganicHotspotVisibility(
  projected: readonly Readonly<{ x: number; y: number; diameterCss: number; inFrustum: boolean }>[],
) {
  const visible = projected.filter((item) => item.inFrustum && Number.isFinite(item.x)
    && Number.isFinite(item.y));
  const parent = visible.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) { parent[index] = parent[parent[index]!]!; index = parent[index]!; }
    return index;
  };
  for (let i = 0; i < visible.length; i += 1) for (let j = i + 1; j < visible.length; j += 1) {
    const a = visible[i]!; const b = visible[j]!;
    const threshold = Math.max(4, (a.diameterCss + b.diameterCss) * 0.35);
    if (Math.hypot(a.x - b.x, a.y - b.y) >= threshold) continue;
    parent[find(j)] = find(i);
  }
  const sizes = new Map<number, number>();
  for (let index = 0; index < visible.length; index += 1) {
    const root = find(index);
    sizes.set(root, (sizes.get(root) ?? 0) + 1);
  }
  return { catalogCount: projected.length, inFrustumCount: visible.length,
    overlapGroupCount: [...sizes.values()].filter((size) => size > 1).length } as const;
}
