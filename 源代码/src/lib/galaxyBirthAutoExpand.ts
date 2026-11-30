export const GALAXY_BIRTH_AUTO_EXPAND_VERSION = "sidera-galaxy-birth-auto-expand-v1";

export type GalaxyBirthAutoExpandPhase = "idle" | "armed" | "entered" | "dismissed";

export type GalaxyBirthAutoExpandState = {
  version: typeof GALAXY_BIRTH_AUTO_EXPAND_VERSION;
  phase: GalaxyBirthAutoExpandPhase;
  runKey: string;
};

export type GalaxyBirthAutoExpandTransition = {
  state: GalaxyBirthAutoExpandState;
  shouldExpand: boolean;
  shouldCollapse: boolean;
};

export function createGalaxyBirthAutoExpandState(): GalaxyBirthAutoExpandState {
  return {
    version: GALAXY_BIRTH_AUTO_EXPAND_VERSION,
    phase: "idle",
    runKey: "",
  };
}

export function armGalaxyBirthAutoExpand(): GalaxyBirthAutoExpandState {
  return {
    version: GALAXY_BIRTH_AUTO_EXPAND_VERSION,
    phase: "armed",
    runKey: "",
  };
}

export function observeGalaxyBirthRun(
  current: GalaxyBirthAutoExpandState,
  runKey: string,
): GalaxyBirthAutoExpandTransition {
  if (!runKey) {
    return { state: current, shouldExpand: false, shouldCollapse: current.phase !== "entered" };
  }
  if (current.phase === "armed") {
    return {
      state: { ...current, phase: "entered", runKey },
      shouldExpand: true,
      shouldCollapse: false,
    };
  }
  if ((current.phase === "entered" || current.phase === "dismissed") && current.runKey === runKey) {
    return { state: current, shouldExpand: false, shouldCollapse: false };
  }
  return {
    state: createGalaxyBirthAutoExpandState(),
    shouldExpand: false,
    shouldCollapse: true,
  };
}

export function dismissGalaxyBirthAutoExpand(
  current: GalaxyBirthAutoExpandState,
  runKey: string,
): GalaxyBirthAutoExpandState {
  if (current.phase !== "entered" || current.runKey !== runKey) return current;
  return { ...current, phase: "dismissed" };
}

export function clearArmedGalaxyBirthAutoExpand(
  current: GalaxyBirthAutoExpandState,
): GalaxyBirthAutoExpandState {
  return current.phase === "armed" ? createGalaxyBirthAutoExpandState() : current;
}
