import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Solar04Parameters } from "./solar04Parameters";
import { SOLAR04_BLOOM_LAYER } from "./solar04Exterior";
import { solar04ColorGLSL } from "./solar04Shaders";

/** One per Canvas. Call after the host main pass and its layer1 bloom overlay. */
export function createSolar04BloomPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
) {
  const source = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
  });
  source.texture.name = "solar04-raw-hdr";
  source.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.13, 0.18, 3);
  bloom.renderToScreen = false;
  bloom.materialHighPassFilter.toneMapped = false;
  bloom.compositeMaterial.toneMapped = false;
  bloom.blendMaterial.toneMapped = false;
  for (const material of bloom.separableBlurMaterials) material.toneMapped = false;
  // r185's final additive copy normally modifies the original source. We only need
  // the composite mip texture; suppress that write and never overlay source.texture.
  bloom.blendMaterial.colorWrite = false;

  const overlayScene = new THREE.Scene();
  const overlayCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    name: "solar04-blur-only-overlay",
    uniforms: {
      uBloomTexture: { value: bloom.renderTargetsHorizontal[0].texture },
      uOpacity: { value: 0 },
      uExposure: { value: 0.8 },
      uContrast: { value: 1.18 },
      uSaturation: { value: 1.45 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy,0.0,1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBloomTexture;
      uniform float uOpacity;
      varying vec2 vUv;
      ${solar04ColorGLSL}
      void main() {
        vec3 rawBloom = texture2D(uBloomTexture,vUv).rgb;
        if (max(rawBloom.r,max(rawBloom.g,rawBloom.b)) <= 0.0) discard;
        gl_FragColor = vec4(solar04DisplayColor(rawBloom),uOpacity);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    // RGB: dst + src * opacity. Keep the already rendered framebuffer alpha.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  overlayScene.add(quad);
  let disposed = false;
  let targetWidth = 1;
  let targetHeight = 1;
  const clearColor = new THREE.Color();
  const viewport = new THREE.Vector4();
  const scissor = new THREE.Vector4();

  return {
    setSize(width: number, height: number, pixelRatio: number): void {
      if (disposed || !Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(pixelRatio)) return;
      const nextWidth = Math.max(1, Math.round(width * Math.max(0.01, pixelRatio)));
      const nextHeight = Math.max(1, Math.round(height * Math.max(0.01, pixelRatio)));
      if (nextWidth === targetWidth && nextHeight === targetHeight) return;
      targetWidth = nextWidth;
      targetHeight = nextHeight;
      source.setSize(targetWidth, targetHeight);
      bloom.setSize(targetWidth, targetHeight);
    },
    renderOverlay(parameters: Solar04Parameters, opacity: number): void {
      if (disposed || !parameters.bloom || parameters.bloomStrength <= 0 || !Number.isFinite(opacity) || opacity <= 0) return;
      bloom.strength = parameters.bloomStrength;
      bloom.threshold = parameters.bloomThreshold;
      bloom.radius = 0.18;
      material.uniforms.uOpacity.value = THREE.MathUtils.clamp(opacity, 0, 1);
      material.uniforms.uExposure.value = parameters.exposure;
      material.uniforms.uContrast.value = parameters.contrast;
      material.uniforms.uSaturation.value = parameters.saturation;

      const previousTarget = renderer.getRenderTarget();
      const previousCubeFace = renderer.getActiveCubeFace();
      const previousMipLevel = renderer.getActiveMipmapLevel();
      const previousMask = camera.layers.mask;
      const previousAutoClear = renderer.autoClear;
      const previousClearAlpha = renderer.getClearAlpha();
      const previousScissorTest = renderer.getScissorTest();
      const previousXr = renderer.xr.enabled;
      const previousShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      const previousShadowNeedsUpdate = renderer.shadowMap.needsUpdate;
      const previousBackground = scene.background;
      const previousOverride = scene.overrideMaterial;
      renderer.getClearColor(clearColor);
      renderer.getViewport(viewport);
      renderer.getScissor(scissor);
      try {
        renderer.autoClear = false;
        renderer.xr.enabled = false;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.setScissorTest(false);
        renderer.setClearColor(0x000000, 0);
        camera.layers.set(SOLAR04_BLOOM_LAYER);
        scene.background = null;
        scene.overrideMaterial = null;
        renderer.setRenderTarget(source);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
        // The HDR body in layer2 establishes depth before the transparent ribbons.
        // The only texture sampled by our overlay is the blur composite at h[0].
        bloom.render(renderer, source, source, 0, false);

        camera.layers.mask = previousMask;
        scene.background = previousBackground;
        scene.overrideMaterial = previousOverride;
        renderer.setViewport(viewport);
        renderer.setScissor(scissor);
        renderer.setScissorTest(previousScissorTest);
        renderer.setRenderTarget(previousTarget, previousCubeFace, previousMipLevel);
        renderer.render(overlayScene, overlayCamera);
      } finally {
        scene.background = previousBackground;
        scene.overrideMaterial = previousOverride;
        camera.layers.mask = previousMask;
        renderer.autoClear = previousAutoClear;
        renderer.xr.enabled = previousXr;
        renderer.shadowMap.autoUpdate = previousShadowAutoUpdate;
        renderer.shadowMap.needsUpdate = previousShadowNeedsUpdate;
        renderer.setClearColor(clearColor, previousClearAlpha);
        renderer.setViewport(viewport);
        renderer.setScissor(scissor);
        renderer.setScissorTest(previousScissorTest);
        renderer.setRenderTarget(previousTarget, previousCubeFace, previousMipLevel);
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      source.dispose();
      // r185 UnrealBloomPass.dispose omits its high-pass material.
      bloom.materialHighPassFilter.dispose();
      bloom.dispose();
      geometry.dispose();
      material.dispose();
      overlayScene.clear();
    },
  };
}
