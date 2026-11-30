/** Decorative density field; none of these positions are semantic coordinates. */
export type NebulaVec3 = [number, number, number];
export type NebulaCloudDescriptor = {
  id: number;
  position: NebulaVec3;
  rotation: NebulaVec3;
  scale: NebulaVec3;
  atlas: number;
  tile: number;
  phase: number;
};

export function nebulaStableUnit(value: string, salt = 0): number {
  let hash = (2166136261 ^ salt) >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d) >>> 0;
  hash ^= hash >>> 15;
  return (hash >>> 0) / 4294967296;
}

// Branches share an irregular volume, rather than eight equally spaced parallel strips.
const FILAMENT_ENDPOINTS: [NebulaVec3, NebulaVec3][] = [
  [[-0.95, -0.5, -0.18], [0.86, 0.45, 0.0]],
  [[-0.8, -0.25, 0.22], [0.36, 0.83, -0.16]],
  [[-0.48, -0.72, 0.05], [0.65, 0.72, 0.3]],
  [[-0.25, -0.68, -0.3], [0.98, -0.02, 0.15]],
  [[-0.82, 0.15, 0.1], [0.82, 0.3, -0.32]],
  [[-0.25, 0.53, -0.14], [0.84, -0.48, 0.2]],
  [[0.15, -0.42, 0.22], [-0.36, 0.88, -0.08]],
  [[0.48, 0.35, -0.22], [-0.6, -0.5, 0.25]],
];

/** Eight interlocking curved filaments, each with three overlapping depth sections. */
export function nebulaFilamentPoint(filament: number, t: number): NebulaVec3 {
  const [start, end] = FILAMENT_ENDPOINTS[filament % FILAMENT_ENDPOINTS.length];
  const phase = filament * 2.399963229728653;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.max(0.01, Math.hypot(dx, dy));
  const arc = Math.sin(t * Math.PI) * (0.16 + Math.sin(phase) * 0.12);
  return [
    start[0] + dx * t - dy / length * arc,
    start[1] + dy * t + dx / length * arc,
    start[2] + (end[2] - start[2]) * t + Math.sin(t * Math.PI) * Math.cos(phase) * 0.16,
  ];
}

export function createNebulaCloudDescriptors(): NebulaCloudDescriptor[] {
  return Array.from({ length: 24 }, (_, id) => {
    const filament = Math.floor(id / 3);
    const segment = id % 3;
    const phase = filament * 2.399963229728653;
    const t = 0.17 + segment * 0.33;
    const before = nebulaFilamentPoint(filament, t - 0.01);
    const after = nebulaFilamentPoint(filament, t + 0.01);
    const tangent: NebulaVec3 = [after[0] - before[0], after[1] - before[1], after[2] - before[2]];
    return {
      id,
      position: nebulaFilamentPoint(filament, t),
      rotation: [
        Math.sin(phase + segment * 0.8) * 0.52,
        -Math.atan2(tangent[2], Math.hypot(tangent[0], tangent[1])),
        Math.atan2(tangent[1], tangent[0]),
      ],
      // Broad middle folds join narrower branch ends into one hierarchical silhouette.
      scale: [0.89 + (segment === 1 ? 0.28 : 0) + (filament % 3) * 0.055,
        1.0 + (segment === 1 ? 0.38 : 0) + (filament % 3) * 0.12, 1],
      atlas: Math.floor(filament / 4),
      tile: filament % 4,
      phase,
    };
  });
}

/** Stable paper identity samples the same filaments as the cloud layer, not a shell. */
export function sampleNebulaBirthPosition(paperId: string, scale = 1): NebulaVec3 {
  const filament = Math.min(7, Math.floor(nebulaStableUnit(paperId, 23) * 8));
  const t = 0.03 + nebulaStableUnit(paperId, 127) * 0.94;
  const point = nebulaFilamentPoint(filament, t);
  const before = nebulaFilamentPoint(filament, t - 0.01);
  const after = nebulaFilamentPoint(filament, t + 0.01);
  const dx = after[0] - before[0];
  const dy = after[1] - before[1];
  const tangentLength = Math.max(0.001, Math.hypot(dx, dy));
  const width = 0.045 + Math.sin(t * Math.PI) * 0.095;
  const radial = (nebulaStableUnit(paperId, 443) + nebulaStableUnit(paperId, 587) - 1) * width;
  const depth = (nebulaStableUnit(paperId, 911) - 0.5) * 0.16;
  return [(point[0] - dy / tangentLength * radial) * scale,
    (point[1] + dx / tangentLength * radial) * scale, (point[2] + depth) * scale];
}
