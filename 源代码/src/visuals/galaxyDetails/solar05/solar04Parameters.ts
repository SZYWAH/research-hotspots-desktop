export type Solar04Parameters = {
  exposure: number;
  contrast: number;
  saturation: number;
  activity: number;
  coreSpread: number;
  prominence: number;
  corona: number;
  coronaExtent: number;
  bloom: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  surfaceMotion: boolean;
  activityMotion: boolean;
  prominenceMotion: boolean;
  rotation: boolean;
  surfaceSpeed: number;
  pulseSpeed: number;
  prominenceSpeed: number;
  prominenceAmplitude: number;
  rotationSpeed: number;
};

export const DEFAULT_SOLAR04_PARAMETERS: Solar04Parameters = Object.freeze({
  exposure: 0.8,
  contrast: 1.18,
  saturation: 1.45,
  activity: 1,
  coreSpread: 1,
  prominence: 0.8,
  corona: 0.6,
  coronaExtent: 1,
  bloom: true,
  bloomStrength: 0.13,
  bloomThreshold: 3,
  surfaceMotion: true,
  activityMotion: true,
  prominenceMotion: true,
  rotation: true,
  surfaceSpeed: 1,
  pulseSpeed: 1,
  prominenceSpeed: 1,
  prominenceAmplitude: 1,
  rotationSpeed: 1,
});
