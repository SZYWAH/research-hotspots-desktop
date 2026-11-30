/** A view-local clock. Wall time never advances a paused or hidden animation. */
export type GalaxyBirthPlaybackClock = {
  nowMs: number;
  wallNowMs: number;
  deltaMs: number;
  deltaSeconds: number;
  paused: boolean;
  hidden: boolean;
};

export function createGalaxyBirthPlaybackClock(wallNowMs = 0, playbackNowMs = 0): GalaxyBirthPlaybackClock {
  return { nowMs: playbackNowMs, wallNowMs, deltaMs: 0, deltaSeconds: 0, paused: false, hidden: false };
}

/** Mutates the single clock shared by narrative, particles, dust and camera. */
export function advanceGalaxyBirthPlaybackClock(
  clock: GalaxyBirthPlaybackClock,
  wallNowMs: number,
  options: { paused?: boolean; hidden?: boolean } = {},
) {
  const paused = Boolean(options.paused);
  const hidden = Boolean(options.hidden);
  const elapsed = Number.isFinite(wallNowMs) ? Math.max(0, wallNowMs - clock.wallNowMs) : 0;
  // A visibility/pause transition consumes no catch-up delta even when there
  // were no RAF callbacks while the WebView was suspended.
  clock.deltaMs = paused || hidden || clock.paused || clock.hidden ? 0 : Math.min(64, elapsed);
  clock.deltaSeconds = clock.deltaMs / 1_000;
  clock.nowMs += clock.deltaMs;
  if (Number.isFinite(wallNowMs)) clock.wallNowMs = wallNowMs;
  clock.paused = paused;
  clock.hidden = hidden;
  return clock;
}
