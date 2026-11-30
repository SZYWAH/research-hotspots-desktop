/** Private r185 AgX in linear sRGB. Never reads the host toneMappingExposure. */
export const solar04ColorGLSL = /* glsl */ `
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;

  vec3 solar04AgXContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return 15.5*x4*x2 - 40.14*x4*x + 31.96*x4
      - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232;
  }
  vec3 solar04DisplayColor(vec3 color) {
    // Transposed matrices from Three r185 tonemapping_pars_fragment.
    const mat3 toRec2020 = mat3(
      vec3(0.6274, 0.0691, 0.0164),
      vec3(0.3293, 0.9195, 0.0880),
      vec3(0.0433, 0.0113, 0.8956)
    );
    const mat3 toSRGB = mat3(
      vec3(1.6605, -0.1246, -0.0182),
      vec3(-0.5876, 1.1329, -0.1006),
      vec3(-0.0728, -0.0083, 1.1187)
    );
    const mat3 inset = mat3(
      vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
      vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
      vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859)
    );
    const mat3 outset = mat3(
      vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
      vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
      vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
    );
    // Keep empty bloom exactly black without evaluating logarithms.
    if (max(color.r, max(color.g, color.b)) <= 0.0) return vec3(0.0);
    color = inset * (toRec2020 * (max(color, vec3(0.0)) * uExposure));
    color = clamp((log2(max(color, vec3(1e-10))) + 12.47393) / 16.499999, 0.0, 1.0);
    color = outset * solar04AgXContrast(color);
    color = toSRGB * pow(max(color, vec3(0.0)), vec3(2.2));
    color = pow(clamp(color, 0.0, 1.0), vec3(uContrast));
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    return clamp(mix(vec3(luminance), color, uSaturation), 0.0, 1.0);
  }
`;

/** Insert inside main, after linear HDR gl_FragColor. Raw variants omit both transforms. */
export const solar04OutputGLSL = /* glsl */ `
  #ifndef SOLAR04_RAW
    gl_FragColor.rgb = solar04DisplayColor(gl_FragColor.rgb);
    #include <colorspace_fragment>
  #endif
`;

export const solar04NoiseGLSL = /* glsl */ `
  float hash3(vec3 p) {
    p = fract(p * .1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(
      mix(mix(hash3(i), hash3(i+vec3(1,0,0)), f.x),
          mix(hash3(i+vec3(0,1,0)), hash3(i+vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i+vec3(0,0,1)), hash3(i+vec3(1,0,1)), f.x),
          mix(hash3(i+vec3(0,1,1)), hash3(i+vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

export const bodyVertex = /* glsl */ `
  varying vec3 vLocal, vNormal, vView;
  void main() {
    vLocal = position * 2.0;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = -p.xyz;
    gl_Position = projectionMatrix * p;
  }
`;

export const bodyFragment = /* glsl */ `
  uniform sampler2D uSurface, uActivity;
  uniform float uFlowTime, uPulseTime, uActivityStrength, uCoreSpread, uOpacity, uDetailBlend;
  uniform vec3 uFeet[8], uCenters[4];
  uniform float uRadii[4];
  varying vec3 vLocal, vNormal, vView;
  const float PI = 3.14159265359;
  ${solar04NoiseGLSL}
  ${solar04ColorGLSL}
  vec2 sphereUV(vec3 n) {
    return vec2(atan(n.y,n.x)/(2.0*PI), acos(clamp(-n.z,-1.0,1.0))/PI);
  }
  vec3 sampleField(sampler2D map, vec3 n) {
    vec2 uv = sphereUV(n);
    // Wrapped derivatives preserve the mip level across the longitude seam.
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x+.5);
    dy.x -= floor(dy.x+.5);
    return textureGrad(map, uv, dx, dy).rgb;
  }
  vec3 palette(float x) {
    vec3 c = mix(vec3(.035,.001,.0002),vec3(.24,.012,.0006),smoothstep(.16,.34,x));
    c = mix(c,vec3(.7,.09,.002),smoothstep(.34,.49,x));
    c = mix(c,vec3(1,.36,.015),smoothstep(.49,.65,x));
    c = mix(c,vec3(1,.68,.15),smoothstep(.65,.84,x));
    return mix(c,vec3(1,.93,.65),smoothstep(.84,1.0,x));
  }
  void main() {
    if (uOpacity <= 0.0) discard;
    vec3 n = normalize(vLocal);
    float facing = max(dot(normalize(vNormal),normalize(vView)),0.0);
    // One red/orange/gold radiance model at every distance. textureGrad filters
    // all field channels at the actual pixel footprint; detail only attenuates
    // subpixel grain and movement, never substitutes a flat yellow material.
    vec3 activity = sampleField(uActivity, n);
    vec3 tangent = cross(vec3(0,0,1),n)*.24;
    float phase = 0.0;
    for (int r=0; r<4; r++) {
      vec3 da = n-uFeet[r*2], db = n-uFeet[r*2+1];
      vec3 field = da/pow(dot(da,da)+.012,1.5)-db/pow(dot(db,db)+.012,1.5);
      field -= n*dot(n,field);
      float envelope = exp(-dot(n-uCenters[r],n-uCenters[r])/(uRadii[r]*uRadii[r]));
      tangent += field/(length(field)+.001)*envelope*2.0;
      phase += float(r+1)*envelope*1.9;
    }
    tangent /= length(tangent)+.001;
    float spread = max(uCoreSpread, .001);
    float activeCore = pow(max(activity.r,0.0), 1.0/(spread*spread));
    vec3 drift = tangent*.024*(1.0-smoothstep(.06,.45,activeCore)*.96)*uDetailBlend;
    float p = fract(uFlowTime*.09), q = fract(uFlowTime*.09+.5), blend = abs(p-.5)*2.0;
    vec3 fields = mix(sampleField(uSurface,normalize(n-drift*p)),
      sampleField(uSurface,normalize(n-drift*q)),blend);
    float footprint = length(fwidth(n));
    float microVisible = (1.0-smoothstep(.009,.026,footprint))*uDetailBlend;
    float granules = noise3(n*310.0+vec3(uFlowTime*.24,0,uFlowTime*.13));
    float micro = (granules-.5)*.075*microVisible;
    float pulse = .88+.12*sin(uPulseTime*1.25+phase)*uDetailBlend+.035*sin(uPulseTime*2.1+phase*2.0)*uDetailBlend;
    float core = activeCore*pulse*uActivityStrength;
    float chroma = fields.r+fields.g*.40+fields.b*.04+.018+micro+core*1.05;
    float energy = (1.1+fields.g*5.5+core*18.0)*(1.0+(granules-.5)*.2*microVisible);
    vec3 color = palette(chroma)*energy*(.86+.14*sqrt(facing));
    color += vec3(1,.44,.04)*pow(1.0-facing,12.0)*.45;
    // The same palette and energy drive both display and raw bloom. At detail
    // weight 1 the approved close-up expression and amplitudes are recovered.
    gl_FragColor = vec4(color, uOpacity);
    ${solar04OutputGLSL}
  }
`;

export const coronaVertex = /* glsl */ `
  varying vec2 vScreen;
  void main() {
    vScreen = position.xy;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

export const coronaFragment = /* glsl */ `
  uniform mat4 uInvProjection, uCameraWorld, uStarInverse, uStarWorld, uViewProjection;
  uniform float uTime, uStrength, uExtent, uOpacity;
  varying vec2 vScreen;
  ${solar04NoiseGLSL}
  ${solar04ColorGLSL}
  void main() {
    // Unproject both endpoints: supports perspective and orthographic cameras,
    // translated/rotated/scaled parents, and any render-target resolution.
    vec4 nearView = uInvProjection * vec4(vScreen,-1.0,1.0);
    vec4 farView = uInvProjection * vec4(vScreen,1.0,1.0);
    vec3 origin = (uStarInverse*uCameraWorld*vec4(nearView.xyz/nearView.w,1.0)).xyz;
    vec3 endpoint = (uStarInverse*uCameraWorld*vec4(farView.xyz/farView.w,1.0)).xyz;
    vec3 ray = normalize(endpoint-origin);
    float along = dot(-origin,ray);
    vec3 closest = origin+along*ray;
    float impact = length(closest)/.5;
    float extent = max(uExtent,.001);
    // Evaluate derivatives before the per-fragment discard; derivatives after
    // divergent control flow are undefined at the silhouette's pixel quads.
    float aa = max(fwidth(impact),.0006);
    // This halo has no on-disc contribution, including at partial body opacity.
    if (along <= 0.0 || impact < 1.0 || impact > 1.0+.30*extent) discard;
    vec3 radial = normalize(closest);
    float d = max(impact-1.0,0.0)/extent;
    float localNoise = noise3(radial*24.0+vec3(0,0,-uTime*.14));
    float fil = noise3(radial*140.0+vec3(d*80.0-uTime*.65));
    float taper = .008+.021*pow(localNoise,2.0);
    float glow = exp(-d/taper)*(.22+.75*pow(localNoise,2.0));
    float fine = exp(-d/(taper*1.6))*pow(fil,3.0)*.35;
    float rim = exp(-d/.0035)*.8;
    float edge = smoothstep(1.0,1.0+aa,impact)*(1.0-smoothstep(.17,.27,d));
    float alpha = (rim+glow+fine)*edge*uStrength;
    if (alpha < .002 || uOpacity <= 0.0) discard;
    // Use the physical closest-point plane for the depth test, not the fullscreen quad.
    vec4 clip = uViewProjection*uStarWorld*vec4(closest,1.0);
    if (clip.w <= 0.0) discard;
    float depth = clip.z/clip.w*.5+.5;
    if (depth < 0.0 || depth > 1.0) discard;
    gl_FragDepth = depth;
    vec3 color = mix(vec3(2.8,.37,.008),vec3(4.5,2.0,.14),exp(-d/.012));
    gl_FragColor = vec4(color, min(alpha,1.0)*uOpacity);
    ${solar04OutputGLSL}
  }
`;

export const prominenceVertex = /* glsl */ `
  attribute float aAlong, aSide, aStrand, aSeed, aWidth;
  attribute vec3 aTangent, aNormal;
  uniform float uTime, uAmplitude, uWorldScale;
  varying float vAlong, vSide, vStrand, vSeed;
  void main() {
    vAlong=aAlong; vSide=aSide; vStrand=aStrand; vSeed=aSeed;
    float endpointWeight = sin(3.14159265359*aAlong);
    float phase = aSeed*6.28318530718+aStrand*.73;
    float wave = sin(uTime*(.42+aSeed*.16)+aAlong*(8.0+aSeed*3.5)+phase);
    float curl = sin(uTime*.23+aAlong*18.0+phase*1.7);
    float displacement = uAmplitude*endpointWeight;
    vec3 p = position;
    p += aNormal*(.0026*wave+.0011*curl)*displacement;
    p += aTangent*(.0017*sin(uTime*.31+aAlong*12.0+phase))*displacement;
    vec4 centerView = modelViewMatrix*vec4(p,1.0);
    vec3 tangentView = normalize((modelViewMatrix*vec4(aTangent,0.0)).xyz);
    vec3 facingSide = cross(tangentView,normalize(-centerView.xyz));
    float facingLength = length(facingSide);
    facingSide = facingLength > .0001 ? facingSide/facingLength : vec3(1,0,0);
    float widthVariation = .84+.16*sin(aAlong*22.0+phase);
    // Width is applied after modelViewMatrix, so include the complete model scale.
    centerView.xyz += facingSide*aSide*aWidth*widthVariation*uWorldScale;
    gl_Position = projectionMatrix*centerView;
  }
`;

export const prominenceFragment = /* glsl */ `
  uniform float uTime, uStrength, uDensity, uOpacity;
  uniform vec3 uColor, uGold;
  varying float vAlong, vSide, vStrand, vSeed;
  ${solar04ColorGLSL}
  float hash21(vec2 p) {
    p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32);
    return fract(p.x*p.y);
  }
  float noise21(vec2 p) {
    vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),
      mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);
  }
  void main() {
    float across=abs(vSide);
    float edge=1.0-smoothstep(.58,1.0,across);
    float softCore=1.0-smoothstep(.03,.78,across);
    float flow=.72+.28*sin(vAlong*31.0-uTime*1.7+vStrand*.41+vSeed*6.0);
    float broadNoise=noise21(vec2(vAlong*15.0-uTime*.55+vSeed*9.0,vStrand*.19));
    float fineNoise=noise21(vec2(vAlong*48.0-uTime*1.05+vSeed*17.0,vStrand*.73));
    float density=mix(.68,1.0,broadNoise)*mix(.84,1.0,fineNoise);
    float alpha=edge*(.35+.65*softCore)*flow*density*uDensity*uStrength;
    vec3 color=mix(uColor,uGold,smoothstep(.18,.82,softCore*flow+broadNoise*.22));
    float emission=(1.35+1.75*softCore)*uStrength;
    if (alpha <= 0.0 || uOpacity <= 0.0) discard;
    gl_FragColor=vec4(color*emission,min(alpha,.96)*uOpacity);
    ${solar04OutputGLSL}
  }
`;
