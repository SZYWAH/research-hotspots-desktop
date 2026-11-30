/** CSS pixels, independent of framebuffer DPR. Curves have zero slope at both ends. */
export function solar04Ramp(diameter: number, start: number, end: number): number {
  const x = Math.max(0, Math.min(1, (diameter - start) / (end - start)));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export function solar04Lod(diameter: number) {
  const pixels = Math.max(0, Number.isFinite(diameter) ? diameter : 0);
  return {
    body: solar04Ramp(pixels, 6, 40),
    core: 1 - solar04Ramp(pixels, 6, 40),
    detail: solar04Ramp(pixels, 56, 220),
    exterior: solar04Ramp(pixels, 80, 220),
    bloom: solar04Ramp(pixels, 80, 220),
    corona: solar04Ramp(pixels, 24, 100),
  };
}
