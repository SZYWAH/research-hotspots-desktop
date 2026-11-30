/** Local display transform only; the Canvas renderer and solar exposure are untouched. */
export const paper03ColorGLSL = /* glsl */ `
  vec3 paper03Shoulder(vec3 inputRadiance) {
    vec3 radiance = max(inputRadiance, vec3(0.0));
    float luminance = dot(radiance, vec3(0.2126, 0.7152, 0.0722));
    // One multiplier preserves RGB ratios (dark blue, ice blue and authored white).
    float scale = 1.0 / (1.0 + 0.18 * luminance);
    float peak = max(radiance.r, max(radiance.g, radiance.b)) * scale;
    // Hue-preserving gamut shoulder: every channel stays below 0.97 linear.
    if (peak > 0.78) {
      float boundedPeak = 0.78 + 0.19 * (1.0 - exp(-(peak - 0.78) / 0.19));
      scale *= boundedPeak / peak;
    }
    return radiance * scale;
  }
`;

export const paper03ScreenVertex = /* glsl */ `
  uniform vec2 uViewport;
  uniform float uDiameter;
  varying vec2 vDisc;
  varying vec2 vNdc;
  void main() {
    vDisc = position.xy;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    clip.xy += position.xy * uDiameter / uViewport * clip.w;
    vNdc = clip.xy / clip.w;
    gl_Position = clip;
  }
`;

export const paper03CoreFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity, uPointBlend, uWorldRadius, uExpandedRadius, uOrthographic;
  uniform mat4 uInverseProjection, uProjection;
  uniform vec3 uCenterView;
  varying vec2 vDisc;
  varying vec2 vNdc;
  ${paper03ColorGLSL}
  void main() {
    vec4 near4 = uInverseProjection * vec4(vNdc, -1.0, 1.0);
    vec3 nearPoint = near4.xyz / near4.w;
    vec3 origin = uOrthographic > 0.5 ? nearPoint : vec3(0.0);
    vec3 direction = uOrthographic > 0.5 ? vec3(0.0, 0.0, -1.0) : normalize(nearPoint);
    vec3 offset = origin - uCenterView;
    float closest = dot(offset, direction);
    // Perpendicular distance avoids subtracting two large squared distances.
    vec3 perpendicular = offset - closest * direction;
    float radius2 = dot(perpendicular / uExpandedRadius, perpendicular / uExpandedRadius);
    float edge = max(fwidth(radius2), 0.001);
    float coverage = 1.0 - smoothstep(1.0 - edge, 1.0, radius2);
    if (coverage <= 0.0 || uOpacity <= 0.0) discard;
    float front = sqrt(max(0.0, 1.0 - radius2));
    vec3 surface = origin + direction * (-closest - uExpandedRadius * front);
    vec3 surfaceNormal = normalize(surface - uCenterView);
    float point = 0.025 + 0.975 * pow(front, 11.0);
    float sphere = 0.32 + 0.68 * pow(front, 0.8);
    vec3 radiance = uColor * mix(sphere, point, uPointBlend);
    gl_FragColor = vec4(paper03Shoulder(radiance), coverage * uOpacity);
    // A minimum-pixel proxy never advances depth beyond the physical sphere.
    vec3 physical = uCenterView + surfaceNormal * uWorldRadius;
    vec4 clip = uProjection * vec4(physical, 1.0);
    gl_FragDepth = clamp(0.5 * clip.z / clip.w + 0.5, 0.0, 1.0);
    #include <colorspace_fragment>
  }
`;

export const paper03GlowFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity, uBodyRadius, uFalloff, uNearBlend;
  varying vec2 vDisc;
  varying vec2 vNdc;
  ${paper03ColorGLSL}
  void main() {
    float radius = length(vDisc);
    if (radius >= 1.0 || uOpacity <= 0.0) discard;
    float x = clamp((radius - 0.82) / 0.18, 0.0, 1.0);
    float cutoff = 1.0 - x*x*x*(x*(x*6.0 - 15.0) + 10.0);
    float pointProfile = exp(-5.2 * radius * radius) - exp(-5.2);
    // Continuous at the limb, with no annular maximum, no empty hard ring.
    // At full ownership the physical depth prepass naturally masks the interior.
    float distanceFromLimb = max(0.0, radius - uBodyRadius);
    float nearProfile = 0.18 * exp(-distanceFromLimb / uFalloff);
    float profile = mix(pointProfile, nearProfile, uNearBlend) * cutoff;
    gl_FragColor = vec4(paper03Shoulder(uColor), profile * uOpacity);
    #include <colorspace_fragment>
  }
`;
