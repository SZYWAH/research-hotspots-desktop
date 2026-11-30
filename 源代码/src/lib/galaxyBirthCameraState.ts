export const GALAXY_BIRTH_CAMERA_STATE_VERSION = "sidera-galaxy-birth-camera-v1";

export type GalaxyBirthCameraMode = "global" | "primary";
export type GalaxyBirthCameraOwner = "auto" | "manual";
export type GalaxyBirthCameraPhase = "chaos" | "condensing" | "attracting" | "stabilizing" | "complete";
export type GalaxyBirthCameraPosition = { x: number; y: number; z: number };
export type GalaxyBirthCameraViewport = { width: number; height: number };
export type GalaxyBirthCameraPose = {
  center: GalaxyBirthCameraPosition;
  distance: number;
  azimuth: number;
  elevation: number;
};

export type GalaxyBirthCameraFitRequest = {
  revision: number;
  kind: "fit" | "preserve-projection";
  reason: "initial" | "phase" | "fit" | "mode" | "viewport";
  fromViewport: GalaxyBirthCameraViewport | null;
};

export type GalaxyBirthCameraStateV1 = {
  version: typeof GALAXY_BIRTH_CAMERA_STATE_VERSION;
  runKey: string;
  owner: GalaxyBirthCameraOwner;
  mode: GalaxyBirthCameraMode;
  modeSelection: "auto" | "explicit";
  phase: GalaxyBirthCameraPhase;
  viewport: GalaxyBirthCameraViewport | null;
  expanded: boolean;
  requestRevision: number;
  /** Latest request only. Consume once after ResizeObserver has measured the viewport. */
  pendingFit: GalaxyBirthCameraFitRequest | null;
};

export type GalaxyBirthCameraEvent =
  | { type: "run"; runKey: string; phase?: GalaxyBirthCameraPhase }
  | { type: "phase"; runKey: string; phase: GalaxyBirthCameraPhase }
  | { type: "manual"; runKey: string }
  | { type: "fit"; runKey: string }
  | { type: "mode"; runKey: string; mode: GalaxyBirthCameraMode | "auto" }
  | { type: "viewport"; runKey: string; width: number; height: number; expanded: boolean }
  | { type: "consume-fit"; runKey: string; revision: number };

function automaticMode(phase: GalaxyBirthCameraPhase): GalaxyBirthCameraMode {
  return phase === "stabilizing" || phase === "complete" ? "primary" : "global";
}

function validViewport(viewport: GalaxyBirthCameraViewport | null | undefined) {
  return Boolean(viewport && Number.isFinite(viewport.width) && viewport.width > 0
    && Number.isFinite(viewport.height) && viewport.height > 0);
}

export function createGalaxyBirthCameraState(
  runKey: string,
  options: { phase?: GalaxyBirthCameraPhase; viewport?: GalaxyBirthCameraViewport; expanded?: boolean } = {},
): GalaxyBirthCameraStateV1 {
  const phase = options.phase ?? "chaos";
  return {
    version: GALAXY_BIRTH_CAMERA_STATE_VERSION,
    runKey,
    owner: "auto",
    mode: automaticMode(phase),
    modeSelection: "auto",
    phase,
    viewport: validViewport(options.viewport) ? { ...options.viewport! } : null,
    expanded: options.expanded ?? false,
    requestRevision: 1,
    pendingFit: { revision: 1, kind: "fit", reason: "initial", fromViewport: null },
  };
}

function requestFit(
  state: GalaxyBirthCameraStateV1,
  reason: GalaxyBirthCameraFitRequest["reason"],
  kind: GalaxyBirthCameraFitRequest["kind"] = "fit",
  fromViewport: GalaxyBirthCameraViewport | null = null,
): GalaxyBirthCameraStateV1 {
  const revision = state.requestRevision + 1;
  return {
    ...state,
    requestRevision: revision,
    pendingFit: { revision, kind, reason, fromViewport },
  };
}

/** One state owns both auto framing and explicit interaction. No saved pre-expand pose. */
export function reduceGalaxyBirthCameraState(
  state: GalaxyBirthCameraStateV1,
  event: GalaxyBirthCameraEvent,
): GalaxyBirthCameraStateV1 {
  if (event.type === "run") {
    if (event.runKey === state.runKey) return state;
    return createGalaxyBirthCameraState(event.runKey, {
      phase: event.phase,
      viewport: state.viewport ?? undefined,
      expanded: state.expanded,
    });
  }
  if (event.runKey !== state.runKey) return state;
  switch (event.type) {
    case "manual":
      return state.owner === "manual" && !state.pendingFit
        ? state
        : { ...state, owner: "manual", pendingFit: null };
    case "phase": {
      const mode = state.owner === "auto" && state.modeSelection === "auto"
        ? automaticMode(event.phase)
        : state.mode;
      if (state.phase === event.phase && mode === state.mode) return state;
      const next = { ...state, phase: event.phase, mode };
      return mode === state.mode ? next : requestFit(next, "phase");
    }
    case "fit":
      // Fit current deliberately leaves the selected global/primary mode unchanged.
      return requestFit({ ...state, owner: "auto" }, "fit");
    case "mode": {
      const mode = event.mode === "auto" ? automaticMode(state.phase) : event.mode;
      return requestFit({
        ...state,
        owner: "auto",
        mode,
        modeSelection: event.mode === "auto" ? "auto" : "explicit",
      }, "mode");
    }
    case "viewport": {
      const viewport = { width: event.width, height: event.height };
      if (!validViewport(viewport)) return state;
      const resized = state.viewport?.width !== viewport.width || state.viewport?.height !== viewport.height;
      if (!resized) return state.expanded === event.expanded ? state : { ...state, expanded: event.expanded };
      const next = { ...state, viewport, expanded: event.expanded };
      // Several resize notifications before the next frame coalesce. For manual
      // framing preserve the projection from the last *applied* viewport.
      const fromViewport = state.pendingFit?.kind === "preserve-projection"
        ? state.pendingFit.fromViewport
        : state.viewport;
      return requestFit(next, "viewport", state.owner === "manual" ? "preserve-projection" : "fit", fromViewport);
    }
    case "consume-fit":
      return state.pendingFit?.revision === event.revision ? { ...state, pendingFit: null } : state;
  }
}

function finitePosition(position: GalaxyBirthCameraPosition) {
  return Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z);
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

function percentile(values: number[], ratio: number) {
  if (values.length === 0) return 0;
  const ordered = values.slice().sort((left, right) => left - right);
  return ordered[Math.max(0, Math.min(ordered.length - 1, Math.ceil(ordered.length * ratio) - 1))]!;
}

function cameraTangent(fovDegrees: number) {
  return Math.tan(clamp(Number.isFinite(fovDegrees) ? fovDegrees : 45, 1, 170) * Math.PI / 360);
}

function safeAspect(aspect: number) {
  return Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
}

function shortEdgeTangent(fovDegrees: number, aspect: number) {
  return cameraTangent(fovDegrees) * Math.min(1, safeAspect(aspect));
}

type CameraOffset = { x: number; y: number; towardCamera: number };

function cameraOffset(
  position: GalaxyBirthCameraPosition,
  center: GalaxyBirthCameraPosition,
  azimuth: number,
  elevation: number,
): CameraOffset {
  const x = position.x - center.x;
  const y = position.y - center.y;
  const z = position.z - center.z;
  const cosAz = Math.cos(azimuth);
  const sinAz = Math.sin(azimuth);
  const cosEl = Math.cos(elevation);
  const sinEl = Math.sin(elevation);
  // Matches applyCameraOrbit: Z is up; camera offset is
  // (cos(elevation)*cos(azimuth), cos(elevation)*sin(azimuth), sin(elevation)).
  return {
    x: -sinAz * x + cosAz * y,
    y: -sinEl * cosAz * x - sinEl * sinAz * y + cosEl * z,
    towardCamera: cosEl * cosAz * x + cosEl * sinAz * y + sinEl * z,
  };
}

export type GalaxyBirthCameraProjection = {
  ndcX: number;
  ndcY: number;
  depth: number;
  /** Projected diameter as a fraction of the viewport short edge. */
  shortEdgeCoverage: number;
  /** Maximum absolute NDC axis: 1 is a viewport edge. */
  boundaryCoverage: number;
};

function projectOffset(offset: CameraOffset, distance: number, fovDegrees: number, aspect: number): GalaxyBirthCameraProjection {
  const depth = distance - offset.towardCamera;
  if (depth <= 0) {
    return { ndcX: Infinity, ndcY: Infinity, depth, shortEdgeCoverage: Infinity, boundaryCoverage: Infinity };
  }
  const tangent = cameraTangent(fovDegrees);
  const ndcX = offset.x / (depth * tangent * safeAspect(aspect));
  const ndcY = offset.y / (depth * tangent);
  return {
    ndcX,
    ndcY,
    depth,
    shortEdgeCoverage: Math.hypot(offset.x, offset.y) / (depth * shortEdgeTangent(fovDegrees, aspect)),
    boundaryCoverage: Math.max(Math.abs(ndcX), Math.abs(ndcY)),
  };
}

export function projectGalaxyBirthCameraPoint(
  position: GalaxyBirthCameraPosition,
  camera: GalaxyBirthCameraPose & { fovDegrees: number; aspect: number },
): GalaxyBirthCameraProjection {
  return projectOffset(cameraOffset(position, camera.center, camera.azimuth, camera.elevation), camera.distance, camera.fovDegrees, camera.aspect);
}

export type GalaxyBirthCameraFitOptions = {
  positions: readonly GalaxyBirthCameraPosition[];
  /** Primary mode: the real hotspot center after the presentation transform. */
  center: GalaxyBirthCameraPosition;
  azimuth: number;
  elevation: number;
  /** Effective FOV, including zoom. */
  fovDegrees: number;
  aspect: number;
  mode: GalaxyBirthCameraMode;
  /** Global mode includes every hotspot center, even if no sampled papers exist. */
  hotspotCenters?: readonly GalaxyBirthCameraPosition[];
  /** Previous renderer value, reported for diagnostics; never a world-scale floor. */
  near?: number;
  /** Optional column-major local-to-world matrix, e.g. THREE.Matrix4.elements. */
  worldMatrix?: readonly number[];
};

export type GalaxyBirthCameraFit = {
  ready: boolean;
  requestedMode: GalaxyBirthCameraMode;
  effectiveMode: GalaxyBirthCameraMode;
  coordinateSpace: "world" | "transformed-world";
  clipPolicy: "primary-subject-first" | "global-envelope";
  reason: "target-fit" | "primary-periphery-outside" | "subject-depth-limited" | "global-envelope-limited"
    | "degenerate-geometry" | "waiting-for-geometry" | "invalid-transform";
  center: GalaxyBirthCameraPosition;
  distance: number;
  minDistance: number;
  maxDistance: number;
  near: number;
  far: number;
  previousNear: number | null;
  radiusP90: number;
  coverageP90: number;
  coverageP99: number;
  hotspotBoundaryCoverage: number;
  targetCoverageP90: number;
  constraintLimited: boolean;
  finitePointCount: number;
  outOfViewportPointCount: number;
  clipPlaneExcludedPointCount: number;
};

function transformedPosition(position: GalaxyBirthCameraPosition, matrix: readonly number[] | undefined) {
  if (!matrix) return { ...position };
  const { x, y, z } = position;
  const w = matrix[3]! * x + matrix[7]! * y + matrix[11]! * z + matrix[15]!;
  return {
    x: (matrix[0]! * x + matrix[4]! * y + matrix[8]! * z + matrix[12]!) / w,
    y: (matrix[1]! * x + matrix[5]! * y + matrix[9]! * z + matrix[13]!) / w,
    z: (matrix[2]! * x + matrix[6]! * y + matrix[10]! * z + matrix[14]!) / w,
  };
}

/**
 * Fit actual perspective projections, not a world-space bounding sphere.
 * For a point, coverage <= C iff distance >= depthOffset + radial/(tan*C).
 * Taking quantiles of those thresholds yields an exact monotonic perspective
 * fit without a binary-search loop over all 25K papers on every camera request.
 * Primary framing prioritizes the subject's P90, permitting real peripheral
 * papers outside the viewport. Global framing retains the hotspot envelope.
 * Clip planes derive from the same display-space geometry, not the renderer's
 * initial near=0.1; callers must apply returned near/far with the fitted pose.
 */
export function solveGalaxyBirthCameraFit(options: GalaxyBirthCameraFitOptions): GalaxyBirthCameraFit {
  const validMatrix = !options.worldMatrix || (options.worldMatrix.length === 16
    && options.worldMatrix.every(Number.isFinite));
  const matrix = validMatrix ? options.worldMatrix : undefined;
  const requestedCenter = transformedPosition(options.center, matrix);
  const center = finitePosition(requestedCenter) ? requestedCenter : { x: 0, y: 0, z: 0 };
  const azimuth = Number.isFinite(options.azimuth) ? options.azimuth : 0;
  const elevation = Number.isFinite(options.elevation) ? options.elevation : 0;
  const aspect = safeAspect(options.aspect);
  const tangent = cameraTangent(options.fovDegrees);
  const shortTangent = shortEdgeTangent(options.fovDegrees, aspect);
  const toOffsets = (positions: readonly GalaxyBirthCameraPosition[]) => positions
    .filter(finitePosition).map((position) => transformedPosition(position, matrix))
    .filter(finitePosition).map((position) => cameraOffset(position, center, azimuth, elevation));
  const points = toOffsets(options.positions);
  const hotspots = toOffsets(options.hotspotCenters ?? []);
  // No fallback from a missing primary to a misleading global success. The
  // caller retains pendingFit until primary papers become available.
  const ready = validMatrix && (points.length > 0 || (options.mode === "global" && hotspots.length > 0));
  const fitPoints = points.length > 0 ? points : options.mode === "global" ? hotspots : [];
  const radiusP90 = percentile(fitPoints.map((point) => Math.hypot(point.x, point.y, point.towardCamera)), 0.9);
  const near = clamp(radiusP90 * 0.005, 1e-7, 0.02);
  const targetCoverageP90 = options.mode === "primary" ? 0.55 : 0.8;
  const requestedDistances = points.map((point) => point.towardCamera + Math.hypot(point.x, point.y) / (shortTangent * targetCoverageP90));
  const boundaryDistances = points.map((point) => point.towardCamera + Math.hypot(point.x, point.y) / (shortTangent * 0.94));
  let safetyDistance = near * 4;
  if (options.mode === "global") {
    for (const point of points) safetyDistance = Math.max(safetyDistance, point.towardCamera + near * 4);
  }
  let allHotspotDistance = 0;
  if (options.mode === "global") {
    for (const point of hotspots) {
      allHotspotDistance = Math.max(allHotspotDistance, point.towardCamera + Math.max(
        Math.abs(point.x) / (tangent * aspect * 0.94),
        Math.abs(point.y) / (tangent * 0.94),
        near * 4,
      ));
    }
  }
  const targetDistance = percentile(requestedDistances, 0.9);
  const distance = Math.max(safetyDistance, targetDistance,
    options.mode === "global" ? percentile(boundaryDistances, 0.99) : 0,
    allHotspotDistance) * (1 + 1e-10);
  const minDistance = Math.max(near * 4, distance * 0.08);
  const maxDistance = Math.max(distance * 3, radiusP90 * 4, near * 32);
  let maximumRadius = radiusP90;
  for (const point of [...points, ...hotspots]) {
    maximumRadius = Math.max(maximumRadius, Math.hypot(point.x, point.y, point.towardCamera));
  }
  const far = Math.max(maxDistance + maximumRadius * 2, near * 128);
  const projected = points.map((point) => projectOffset(point, distance, options.fovDegrees, aspect));
  const coverages = projected.map((point) => point.shortEdgeCoverage);
  const coverageP90 = percentile(coverages, 0.9);
  const coverageP99 = percentile(coverages, 0.99);
  const outOfViewportPointCount = projected.filter((point) => point.boundaryCoverage > 1).length;
  const clipPlaneExcludedPointCount = projected.filter((point) => point.depth < near || point.depth > far).length;
  let hotspotBoundaryCoverage = 0;
  for (const point of hotspots) {
    hotspotBoundaryCoverage = Math.max(hotspotBoundaryCoverage, projectOffset(point, distance, options.fovDegrees, aspect).boundaryCoverage);
  }
  const constraintLimited = !ready || radiusP90 <= 1e-10
    || coverageP90 < targetCoverageP90 * 0.9 || coverageP90 > targetCoverageP90 * 1.1;
  const reason: GalaxyBirthCameraFit["reason"] = !validMatrix ? "invalid-transform"
    : !ready ? "waiting-for-geometry"
      : radiusP90 <= 1e-10 ? "degenerate-geometry"
        : options.mode === "primary" && (outOfViewportPointCount > 0 || clipPlaneExcludedPointCount > 0)
          ? "primary-periphery-outside"
          : constraintLimited ? options.mode === "primary" ? "subject-depth-limited" : "global-envelope-limited"
            : "target-fit";
  return {
    ready,
    requestedMode: options.mode,
    effectiveMode: options.mode,
    coordinateSpace: matrix ? "transformed-world" : "world",
    clipPolicy: options.mode === "primary" ? "primary-subject-first" : "global-envelope",
    reason,
    center,
    distance,
    minDistance,
    maxDistance,
    near,
    far,
    previousNear: Number.isFinite(options.near) ? options.near! : null,
    radiusP90,
    coverageP90,
    coverageP99,
    hotspotBoundaryCoverage,
    targetCoverageP90,
    constraintLimited,
    finitePointCount: points.length,
    outOfViewportPointCount,
    clipPlaneExcludedPointCount,
  };
}

export type GalaxyBirthActualCameraProjectionOptions = {
  /** Rendered local positions, ideally sampled from the actual Float32 attribute. */
  positions: readonly GalaxyBirthCameraPosition[];
  /** Subject center in the same local space as positions (not the fitted world center). */
  center: GalaxyBirthCameraPosition;
  worldMatrix?: ArrayLike<number>;
  cameraProjectionMatrix: ArrayLike<number>;
  cameraWorldInverse: ArrayLike<number>;
  width: number;
  height: number;
};

export type GalaxyBirthActualCameraProjection = {
  ready: boolean;
  source: "rendered-camera-matrices";
  inputPointCount: number;
  finitePointCount: number;
  invalidPointCount: number;
  frontPointCount: number;
  behindPointCount: number;
  clippedPointCount: number;
  depthClippedPointCount: number;
  outsideViewportPointCount: number;
  inViewportPointCount: number;
  /** P90/P99 radial diameters about the projected subject center / CSS short edge. */
  coverageP90: number | null;
  coverageP99: number | null;
  centerNdc: GalaxyBirthCameraPosition | null;
  centerOffsetShortEdge: number | null;
  projectedWidthRatio: number | null;
  projectedHeightRatio: number | null;
  reason: "measured" | "no-front-points" | "subject-center-not-projectable" | "invalid-input";
};

/**
 * Measure the matrices actually sent to the renderer, independent of the fit
 * solver. Call after the final camera writer/updateMatrixWorld, and use the
 * same object.matrixWorld and point attribute as the rendered paper Points.
 * Hidden/offscreen points are not silently dropped: callers choose a named
 * population (e.g. all primary vs visible primary), and clipping is explicit.
 */
export function measureGalaxyBirthCameraProjection(
  options: GalaxyBirthActualCameraProjectionOptions,
): GalaxyBirthActualCameraProjection {
  const validMatrix = (matrix: ArrayLike<number> | undefined) => !matrix
    || (matrix.length === 16 && Array.from(matrix).every(Number.isFinite));
  const result: GalaxyBirthActualCameraProjection = {
    ready: false, source: "rendered-camera-matrices", inputPointCount: options.positions.length,
    finitePointCount: 0, invalidPointCount: 0, frontPointCount: 0, behindPointCount: 0,
    clippedPointCount: 0, depthClippedPointCount: 0, outsideViewportPointCount: 0,
    inViewportPointCount: 0, coverageP90: null, coverageP99: null, centerNdc: null,
    centerOffsetShortEdge: null, projectedWidthRatio: null, projectedHeightRatio: null,
    reason: "invalid-input",
  };
  if (!(Number.isFinite(options.width) && options.width > 0 && Number.isFinite(options.height)
    && options.height > 0 && validMatrix(options.worldMatrix)
    && options.cameraProjectionMatrix && validMatrix(options.cameraProjectionMatrix)
    && options.cameraWorldInverse && validMatrix(options.cameraWorldInverse))) return result;
  const multiply = (matrix: ArrayLike<number>, value: readonly number[]) => [
    matrix[0]! * value[0]! + matrix[4]! * value[1]! + matrix[8]! * value[2]! + matrix[12]! * value[3]!,
    matrix[1]! * value[0]! + matrix[5]! * value[1]! + matrix[9]! * value[2]! + matrix[13]! * value[3]!,
    matrix[2]! * value[0]! + matrix[6]! * value[1]! + matrix[10]! * value[2]! + matrix[14]! * value[3]!,
    matrix[3]! * value[0]! + matrix[7]! * value[1]! + matrix[11]! * value[2]! + matrix[15]! * value[3]!,
  ];
  const project = (position: GalaxyBirthCameraPosition) => {
    if (!finitePosition(position)) return null;
    let world = [position.x, position.y, position.z, 1];
    if (options.worldMatrix) world = multiply(options.worldMatrix, world);
    const view = multiply(options.cameraWorldInverse, world);
    const clip = multiply(options.cameraProjectionMatrix, view);
    if (!view.every(Number.isFinite) || !clip.every(Number.isFinite) || Math.abs(view[3]!) < 1e-14) return null;
    const front = -view[2]! / view[3]! > 0;
    if (Math.abs(clip[3]!) < 1e-14) return { front, ndc: null };
    return { front, ndc: { x: clip[0]! / clip[3]!, y: clip[1]! / clip[3]!, z: clip[2]! / clip[3]! } };
  };
  const projectedCenter = project(options.center);
  const shortEdge = Math.min(options.width, options.height);
  if (projectedCenter?.front && projectedCenter.ndc) {
    result.centerNdc = projectedCenter.ndc;
    result.centerOffsetShortEdge = Math.hypot(projectedCenter.ndc.x * options.width,
      projectedCenter.ndc.y * options.height) / shortEdge;
  }
  const diameters: number[] = [];
  let minimumX = Infinity;
  let minimumY = Infinity;
  let maximumX = -Infinity;
  let maximumY = -Infinity;
  for (const position of options.positions) {
    const projected = project(position);
    if (!projected) { result.invalidPointCount += 1; continue; }
    result.finitePointCount += 1;
    if (!projected.front || !projected.ndc) {
      result.behindPointCount += 1;
      result.clippedPointCount += 1;
      continue;
    }
    result.frontPointCount += 1;
    const ndc = projected.ndc;
    const depthClipped = ndc.z < -1 || ndc.z > 1;
    const outside = Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1;
    if (depthClipped) result.depthClippedPointCount += 1;
    if (outside) result.outsideViewportPointCount += 1;
    if (depthClipped || outside) result.clippedPointCount += 1;
    else result.inViewportPointCount += 1;
    minimumX = Math.min(minimumX, ndc.x); maximumX = Math.max(maximumX, ndc.x);
    minimumY = Math.min(minimumY, ndc.y); maximumY = Math.max(maximumY, ndc.y);
    if (result.centerNdc) diameters.push(Math.hypot(
      (ndc.x - result.centerNdc.x) * options.width,
      (ndc.y - result.centerNdc.y) * options.height,
    ) / shortEdge);
  }
  if (result.frontPointCount > 0) {
    result.projectedWidthRatio = (maximumX - minimumX) * 0.5 * options.width / shortEdge;
    result.projectedHeightRatio = (maximumY - minimumY) * 0.5 * options.height / shortEdge;
  }
  if (diameters.length > 0) {
    result.coverageP90 = percentile(diameters, 0.9);
    result.coverageP99 = percentile(diameters, 0.99);
    result.ready = true;
    result.reason = "measured";
  } else result.reason = result.frontPointCount === 0 ? "no-front-points" : "subject-center-not-projectable";
  return result;
}

/** Preserve the current user target/orientation and relative short-edge scale on resize. */
export function preserveGalaxyBirthCameraProjection<T extends GalaxyBirthCameraPose>(
  pose: T,
  previousViewport: GalaxyBirthCameraViewport | null,
  nextViewport: GalaxyBirthCameraViewport,
  fovDegrees: number,
): T {
  if (!validViewport(previousViewport) || !validViewport(nextViewport)) return { ...pose, center: { ...pose.center } };
  const previousTangent = shortEdgeTangent(fovDegrees, previousViewport!.width / previousViewport!.height);
  const nextTangent = shortEdgeTangent(fovDegrees, nextViewport.width / nextViewport.height);
  return {
    ...pose,
    center: { ...pose.center },
    distance: pose.distance * previousTangent / nextTangent,
  };
}
