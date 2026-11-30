import type { GalaxyBirthScreenPresentationProfile } from "./galaxyBirthScreenPresentation.ts";

export const GALAXY_BIRTH_DENSITY_CELL_PX = 2.5;
export const GALAXY_BIRTH_DENSITY_SELECTION_MS = 100;
export const GALAXY_BIRTH_DENSITY_FADE_MS = 400;
const CLARITY_MIN_SPACING_CSS = 2.6;
const CLARITY_CORE_GAP_CSS = 0.6;
const CLARITY_SPACING = { minSpacingCss: CLARITY_MIN_SPACING_CSS, coreGapCss: CLARITY_CORE_GAP_CSS };
const MACRO_CRISP_SPACING = { minSpacingCss: 3.0, coreGapCss: 0.8 };
type ClaritySpacing = typeof CLARITY_SPACING;

export type GalaxyBirthDensityPoint = {
  paperId: string;
  /** Coordinates are CSS pixels, not device pixels. */
  x: number;
  y: number;
  inViewport: boolean;
  representative: boolean;
  previewMember: boolean;
  /** Visible core radius in CSS pixels, excluding halo/trail carrier padding. */
  coreRadiusCss?: number;
};

type DensityMember = {
  rank: number;
  alpha: number;
  target: number;
};

type ClaritySample = {
  paperId: string;
  x: number;
  y: number;
  radius: number;
};

type ClarityGrid<T extends ClaritySample> = {
  cellPx: number;
  maxRadius: number;
  spacing: ClaritySpacing;
  cells: Map<string, T[]>;
};

export type GalaxyBirthDensityOptions = {
  allowFormal?: boolean;
  cellPx?: number;
  immediate?: boolean;
  limitRepresentatives?: boolean;
  /** Opt-in for the DEV static Gate A; legacy density behavior stays unchanged. */
  clarityPriority?: boolean;
  /** macro-crisp opts into clarity with its larger core gap; omission is legacy. */
  profile?: GalaxyBirthScreenPresentationProfile;
};

export type GalaxyBirthDensityState = {
  runKey: string;
  members: Map<string, DensityMember>;
  alphaByPaperId: Map<string, number>;
  lastSelectionMs: number;
  lastAdvancedMs: number;
  selectedCount: number;
  visibleCount: number;
  /** Whether the opt-in clarity branch has completed its first selection. */
  initialized: boolean;
  neighborRejectedCount: number;
  /** Geometric conflict pairs whose actual output weights both exceed 0.01. */
  overlapCount: number;
  /** Maximum closed-neighborhood sum of actual output weights, bounded by 1. */
  maxConflictWeight: number;
  /** Latest supplied CSS projections, reused when a fade-only call supplies []. */
  claritySamples: Map<string, ClaritySample>;
};

function stableRank(paperId: string) {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < paperId.length; index += 1) {
    hash ^= paperId.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash / 0xffffffff;
}

export function createGalaxyBirthDensityState(runKey: string, nowMs = 0): GalaxyBirthDensityState {
  return {
    runKey,
    members: new Map(),
    alphaByPaperId: new Map(),
    lastSelectionMs: Number.NEGATIVE_INFINITY,
    lastAdvancedMs: nowMs,
    selectedCount: 0,
    visibleCount: 0,
    initialized: false,
    neighborRejectedCount: 0,
    overlapCount: 0,
    maxConflictWeight: 0,
    claritySamples: new Map(),
  };
}

function createClarityGrid<T extends ClaritySample>(
  samples: readonly T[],
  spacing: ClaritySpacing,
): ClarityGrid<T> {
  let maxRadius = 0;
  for (const sample of samples) maxRadius = Math.max(maxRadius, sample.radius);
  return {
    // Large cores expand both the grid and query radius, rather than producing
    // an unbounded walk across empty cells or a full-population pair scan.
    cellPx: Math.max(spacing.minSpacingCss, maxRadius + spacing.coreGapCss * 0.5),
    maxRadius,
    spacing,
    cells: new Map(),
  };
}

function insertClaritySample<T extends ClaritySample>(grid: ClarityGrid<T>, sample: T) {
  const key = `${Math.floor(sample.x / grid.cellPx)},${Math.floor(sample.y / grid.cellPx)}`;
  const cell = grid.cells.get(key);
  if (cell) cell.push(sample);
  else grid.cells.set(key, [sample]);
}

function visitClarityConflicts<T extends ClaritySample>(
  grid: ClarityGrid<T>,
  sample: ClaritySample,
  visit: (other: T) => boolean | void,
) {
  const cellX = Math.floor(sample.x / grid.cellPx);
  const cellY = Math.floor(sample.y / grid.cellPx);
  const range = Math.ceil(Math.max(grid.spacing.minSpacingCss / grid.cellPx,
    sample.radius / grid.cellPx + grid.maxRadius / grid.cellPx + grid.spacing.coreGapCss / grid.cellPx));
  for (let dx = -range; dx <= range; dx += 1) {
    for (let dy = -range; dy <= range; dy += 1) {
      const cell = grid.cells.get(`${cellX + dx},${cellY + dy}`);
      if (!cell) continue;
      for (const other of cell) {
        if (other.paperId === sample.paperId) continue;
        const spacing = Math.max(grid.spacing.minSpacingCss,
          sample.radius + other.radius + grid.spacing.coreGapCss);
        const offsetX = sample.x - other.x;
        const offsetY = sample.y - other.y;
        if (offsetX * offsetX + offsetY * offsetY < spacing * spacing
          && visit(other) === true) return true;
      }
    }
  }
  return false;
}

function comparePaperIds(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function claritySample(point: GalaxyBirthDensityPoint): ClaritySample {
  const radius = typeof point.coreRadiusCss === "number" && Number.isFinite(point.coreRadiusCss)
    ? Math.max(0, point.coreRadiusCss) : 1;
  return { paperId: point.paperId, x: point.x, y: point.y, radius };
}

function advanceClarityDensity(
  state: GalaxyBirthDensityState,
  points: readonly GalaxyBirthDensityPoint[],
  nowMs: number,
  options: GalaxyBirthDensityOptions,
) {
  const spacing = options.profile === "macro-crisp" ? MACRO_CRISP_SPACING : CLARITY_SPACING;
  const firstSelection = !state.initialized;
  const select = firstSelection || options.immediate
    || nowMs - state.lastSelectionMs >= GALAXY_BIRTH_DENSITY_SELECTION_MS;
  if (select) {
    const candidates: Array<ClaritySample & {
      representative: boolean; previewMember: boolean; score: number;
    }> = [];
    state.claritySamples.clear();
    for (const point of points) {
      let member = state.members.get(point.paperId);
      if (!member) {
        // New stars must not flash at full opacity before density selection.
        member = { rank: stableRank(point.paperId), alpha: 0, target: 0 };
        state.members.set(point.paperId, member);
      }
      if (!point.inViewport || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      const sample = claritySample(point);
      // Retain ineligible outgoing stars for conflict normalization while fading.
      state.claritySamples.set(point.paperId, sample);
      if (!point.previewMember && !point.representative && !options.allowFormal) continue;
      candidates.push({ ...sample, representative: point.representative,
        previewMember: point.previewMember, score: member.rank * (member.target > 0 ? 0.8 : 1) });
    }
    candidates.sort((left, right) => Number(right.representative) - Number(left.representative)
      || Number(right.previewMember) - Number(left.previewMember)
      || left.score - right.score || comparePaperIds(left.paperId, right.paperId));
    const grid = createClarityGrid(candidates, spacing);
    const selected = new Set<string>();
    state.neighborRejectedCount = 0;
    for (const candidate of candidates) {
      // Representatives have priority, never an exemption from core spacing.
      if (visitClarityConflicts(grid, candidate, () => true)) {
        state.neighborRejectedCount += 1;
      } else {
        selected.add(candidate.paperId);
        insertClaritySample(grid, candidate);
      }
    }
    for (const [id, member] of state.members) member.target = selected.has(id) ? 1 : 0;
    state.selectedCount = selected.size;
    state.lastSelectionMs = nowMs;
    state.initialized = true;
  } else if (points.length > 0) {
    // A camera/viewport update may supply fresh projections between selections.
    // Normalize against the current picture without advancing the 100 ms chooser.
    state.claritySamples.clear();
    for (const point of points) {
      if (state.members.has(point.paperId) && point.inViewport
        && Number.isFinite(point.x) && Number.isFinite(point.y)) {
        state.claritySamples.set(point.paperId, claritySample(point));
      }
    }
  }

  const dt = Math.max(0, Math.min(64, nowMs - state.lastAdvancedMs));
  const step = dt / GALAXY_BIRTH_DENSITY_FADE_MS;
  const rows: Array<ClaritySample & {
    rawWeight: number; neighborhoodWeight: number; denominator: number; outputWeight: number;
  }> = [];
  for (const [id, member] of state.members) {
    member.alpha = firstSelection || options.immediate ? member.target
      : member.target > member.alpha ? Math.min(member.target, member.alpha + step)
        : Math.max(member.target, member.alpha - step);
    state.alphaByPaperId.set(id, 0);
    const sample = state.claritySamples.get(id);
    if (sample && member.alpha > 0) rows.push({ ...sample, rawWeight: member.alpha,
      neighborhoodWeight: member.alpha, denominator: 1, outputWeight: 0 });
  }
  // Stable accumulation order also makes the output independent of input order.
  rows.sort((left, right) => comparePaperIds(left.paperId, right.paperId));
  const outputGrid = createClarityGrid(rows, spacing);
  for (const row of rows) insertClaritySample(outputGrid, row);
  for (const row of rows) {
    visitClarityConflicts(outputGrid, row, (other) => { row.neighborhoodWeight += other.rawWeight; });
  }
  for (const row of rows) {
    row.denominator = Math.max(1, row.neighborhoodWeight);
    visitClarityConflicts(outputGrid, row, (other) => {
      row.denominator = Math.max(row.denominator, other.neighborhoodWeight);
    });
    // For any closed neighborhood N, every denominator of a member of N is
    // at least sum(rawWeight in N), so sum(outputWeight in N) cannot exceed 1.
    // Keep raw fades separate: normalization must never restart the 400 ms fade.
    row.outputWeight = row.rawWeight / row.denominator;
    state.alphaByPaperId.set(row.paperId, row.outputWeight);
  }
  state.visibleCount = rows.reduce((count, row) => count + Number(row.outputWeight > 0.01), 0);
  state.overlapCount = 0;
  state.maxConflictWeight = 0;
  for (const row of rows) {
    let outputWeight = row.outputWeight;
    visitClarityConflicts(outputGrid, row, (other) => {
      outputWeight += other.outputWeight;
      if (row.outputWeight > 0.01 && other.outputWeight > 0.01
        && row.paperId < other.paperId) state.overlapCount += 1;
    });
    state.maxConflictWeight = Math.max(state.maxConflictWeight, outputWeight);
  }
  state.lastAdvancedMs = nowMs;
  return state.alphaByPaperId;
}

/** Stable screen-density LOD: only opacity changes, never slots or identities. */
export function advanceGalaxyBirthDensity(
  state: GalaxyBirthDensityState,
  points: readonly GalaxyBirthDensityPoint[],
  nowMs: number,
  options: GalaxyBirthDensityOptions = {},
) {
  if (options.clarityPriority || options.profile === "macro-crisp") {
    return advanceClarityDensity(state, points, nowMs, options);
  }
  state.initialized = false;
  state.neighborRejectedCount = 0;
  state.overlapCount = 0;
  state.maxConflictWeight = 0;
  state.claritySamples.clear();
  const dt = Math.max(0, Math.min(64, nowMs - state.lastAdvancedMs));
  const cellPx = Math.max(1, options.cellPx ?? GALAXY_BIRTH_DENSITY_CELL_PX);
  const select = options.immediate || nowMs - state.lastSelectionMs >= GALAXY_BIRTH_DENSITY_SELECTION_MS;
  if (select) {
    const winners = new Map<string, { id: string; score: number; preview: boolean }>();
    const selected = new Set<string>();
    for (const point of points) {
      let member = state.members.get(point.paperId);
      if (!member) {
        member = { rank: stableRank(point.paperId), alpha: point.previewMember ? 1 : 0, target: 0 };
        state.members.set(point.paperId, member);
      }
      if (!point.inViewport || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      if (!point.previewMember && !point.representative && !options.allowFormal) continue;
      if (point.representative && !options.limitRepresentatives) {
        selected.add(point.paperId);
        continue;
      }
      const key = `${Math.floor(point.x / cellPx)},${Math.floor(point.y / cellPx)}`;
      // Keep a visible cell incumbent unless a substantially better stable
      // candidate arrives; this prevents view-edge jitter from swapping stars.
      const score = (member.rank + (options.limitRepresentatives && !point.representative ? 2 : 0)) * (member.target > 0 ? 0.8 : 1);
      const previous = winners.get(key);
      if (!previous || (point.previewMember && !previous.preview)
        || (point.previewMember === previous.preview && score < previous.score)) {
        winners.set(key, { id: point.paperId, score, preview: point.previewMember });
      }
    }
    for (const winner of winners.values()) selected.add(winner.id);
    for (const [id, member] of state.members) member.target = selected.has(id) ? 1 : 0;
    state.selectedCount = selected.size;
    state.lastSelectionMs = nowMs;
  }
  let visibleCount = 0;
  const step = dt / GALAXY_BIRTH_DENSITY_FADE_MS;
  for (const [id, member] of state.members) {
    member.alpha = options.immediate ? member.target
      : member.target > member.alpha ? Math.min(member.target, member.alpha + step)
        : Math.max(member.target, member.alpha - step);
    state.alphaByPaperId.set(id, member.alpha);
    if (member.alpha > 0.01) visibleCount += 1;
  }
  state.visibleCount = visibleCount;
  state.lastAdvancedMs = nowMs;
  return state.alphaByPaperId;
}
