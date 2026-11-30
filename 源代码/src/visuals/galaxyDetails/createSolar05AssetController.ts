import * as THREE from "three";

import {
  isGalaxyDetailedAssetGenerationCurrent,
  type GalaxyDetailedVisualRequest,
} from "../../lib/galaxyDetailedAssetOwnership";
import type { GalaxyDetailedAssetMode, GalaxyDetailedAssetStatus } from "./galaxyDetailedAssets";
import { createSolar04BloomPipeline } from "./solar05/createSolar04BloomPipeline";
import { createSolar04SystemStar } from "./solar05/createSolar04SystemStar";
import {
  disposeSolar04Assets,
  loadSolar04Assets,
  type Solar04Assets,
} from "./solar05/solar04Assets";
import { DEFAULT_SOLAR04_PARAMETERS } from "./solar05/solar04Parameters";

const SOLAR05_HANDOFF_MS = 320;

type NativeSystemStar = {
  object: THREE.Group;
  setOpacity: (opacity: number) => void;
  setFocusAttenuation: (attenuation: number) => void;
};

export type Solar05AssetControllerDiagnostics = {
  status: GalaxyDetailedAssetStatus;
  loadMs: number;
  ownerId: string;
  requestSequence: number;
  drawCalls: number;
  bloomDrawCalls: number;
  fallbackReason: string;
  geometryDelta: number;
  textureDelta: number;
  released: boolean;
};

function smoothUnit(value: number): number {
  const unit = THREE.MathUtils.clamp(value, 0, 1);
  return unit * unit * (3 - 2 * unit);
}

function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One selected-hotspot Solar05 owner per host Canvas. The host keeps ownership
 * of renderer, scene, camera, resize and RAF.
 */
export function createSolar05AssetController(
  mode: GalaxyDetailedAssetMode,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
) {
  let status: GalaxyDetailedAssetStatus = mode === "blender-r0" ? "idle" : "disabled";
  let assets: Solar04Assets | null = null;
  let star: ReturnType<typeof createSolar04SystemStar> | null = null;
  let bloom: ReturnType<typeof createSolar04BloomPipeline> | null = null;
  let currentRequest: GalaxyDetailedVisualRequest | null = null;
  let ownerRoot: THREE.Group | null = null;
  let nativeStar: NativeSystemStar | null = null;
  let requestSequence = 0;
  let loadGeneration = 0;
  let loading: Promise<void> | null = null;
  let targetVisible = false;
  let blend = 0;
  let transitionFrom = 0;
  let transitionTo = 0;
  let transitionStartedAt = 0;
  let loadStartedAt = 0;
  let loadMs = 0;
  let fallbackReason = "";
  let bloomFallbackReason = "";
  let disposed = false;
  let released = false;
  let lastBaseOpacity = 1;
  const initialGeometries = renderer.info.memory.geometries;
  const initialTextures = renderer.info.memory.textures;

  const beginTransition = (to: number, now: number) => {
    transitionFrom = blend;
    transitionTo = THREE.MathUtils.clamp(to, 0, 1);
    transitionStartedAt = now;
  };

  const attachCurrent = (now = performance.now()) => {
    if (!star || !ownerRoot || !currentRequest || !targetVisible || disposed) return;
    if (star.object.parent !== ownerRoot) {
      star.object.removeFromParent();
      ownerRoot.add(star.object);
    }
    star.object.position.set(0, 0, 0);
    star.object.rotation.set(0, 0, 0);
    star.object.scale.setScalar(1);
    beginTransition(1, now);
    status = "ready";
  };

  const compileStar = async (candidate: ReturnType<typeof createSolar04SystemStar>) => {
    const visibility: Array<{ node: THREE.Object3D; visible: boolean }> = [];
    candidate.object.traverse((node) => {
      visibility.push({ node, visible: node.visible });
      node.visible = true;
    });
    const previousHandler = renderer.debug.onShaderError;
    let shaderError = "";
    renderer.debug.onShaderError = (gl, program, vertexShader, fragmentShader) => {
      shaderError = [
        gl.getProgramInfoLog(program),
        gl.getShaderInfoLog(vertexShader),
        gl.getShaderInfoLog(fragmentShader),
      ].filter(Boolean).join("\n");
    };
    try {
      if (typeof renderer.compileAsync === "function") {
        await renderer.compileAsync(candidate.object, camera);
      } else {
        renderer.compile(candidate.object, camera);
      }
      if (shaderError) throw new Error(shaderError);
    } finally {
      renderer.debug.onShaderError = previousHandler;
      visibility.forEach((entry) => { entry.node.visible = entry.visible; });
    }
  };

  const ensureLoaded = () => {
    if (mode !== "blender-r0" || disposed || star || loading) return;
    const generation = ++loadGeneration;
    loadStartedAt = performance.now();
    status = "loading";
    fallbackReason = "";
    loading = loadSolar04Assets()
      .then(async (loaded) => {
        if (!isGalaxyDetailedAssetGenerationCurrent(loadGeneration, generation, disposed)) {
          disposeSolar04Assets(loaded);
          return;
        }
        const candidate = createSolar04SystemStar(loaded, DEFAULT_SOLAR04_PARAMETERS);
        try {
          await compileStar(candidate);
        } catch (error) {
          candidate.dispose();
          disposeSolar04Assets(loaded);
          throw error;
        }
        if (!isGalaxyDetailedAssetGenerationCurrent(loadGeneration, generation, disposed)) {
          candidate.dispose();
          disposeSolar04Assets(loaded);
          return;
        }
        assets = loaded;
        star = candidate;
        bloom = createSolar04BloomPipeline(renderer, scene, camera);
        loadMs = performance.now() - loadStartedAt;
        status = targetVisible ? "ready" : "idle";
        attachCurrent();
      })
      .catch((error) => {
        if (!isGalaxyDetailedAssetGenerationCurrent(loadGeneration, generation, disposed)) return;
        status = "fallback";
        fallbackReason = `Solar05: ${failureMessage(error)}`;
        loadMs = performance.now() - loadStartedAt;
      })
      .finally(() => {
        if (generation === loadGeneration) loading = null;
      });
  };

  return {
    activate(
      hotspotId: string,
      root: THREE.Group,
      nextNativeStar: NativeSystemStar,
      now = performance.now(),
    ): GalaxyDetailedVisualRequest | null {
      if (mode !== "blender-r0" || disposed) return null;
      if (nativeStar && nativeStar !== nextNativeStar) nativeStar.setOpacity(lastBaseOpacity);
      requestSequence += 1;
      currentRequest = { hotspotId, requestSequence };
      ownerRoot = root;
      nativeStar = nextNativeStar;
      targetVisible = true;
      blend = 0;
      beginTransition(0, now);
      if (star) attachCurrent(now);
      else ensureLoaded();
      return { ...currentRequest };
    },
    deactivate(now = performance.now()): void {
      if (mode !== "blender-r0" || disposed) return;
      requestSequence += 1;
      currentRequest = null;
      targetVisible = false;
      beginTransition(0, now);
    },
    update(
      now: number,
      width: number,
      height: number,
      pixelRatio: number,
      baseOpacity: number,
      focusAttenuation: number,
      timeSeconds: number,
      motionStrength: number,
    ): boolean {
      lastBaseOpacity = THREE.MathUtils.clamp(baseOpacity, 0, 1);
      const progress = smoothUnit((now - transitionStartedAt) / SOLAR05_HANDOFF_MS);
      blend = THREE.MathUtils.lerp(transitionFrom, transitionTo, progress);
      if (nativeStar) {
        nativeStar.setOpacity(lastBaseOpacity * (1 - blend));
        nativeStar.setFocusAttenuation(focusAttenuation);
      }
      if (!star || !ownerRoot) return false;
      if (star.object.parent !== ownerRoot && targetVisible) ownerRoot.add(star.object);
      star.setOpacity(lastBaseOpacity * blend);
      star.setFocusAttenuation(focusAttenuation);
      star.setAnimation(timeSeconds, motionStrength);
      bloom?.setSize(width, height, pixelRatio);
      const changed = star.updateProjection(camera, width, height);
      if (!targetVisible && blend <= 0.0001) {
        star.object.removeFromParent();
        if (nativeStar) nativeStar.setOpacity(lastBaseOpacity);
        ownerRoot = null;
        nativeStar = null;
        status = "idle";
      }
      return changed;
    },
    renderBloomOverlay(): void {
      if (!star || !bloom || disposed || blend <= 0) return;
      try {
        bloom.renderOverlay(DEFAULT_SOLAR04_PARAMETERS, star.getBloomOpacity());
      } catch (error) {
        bloomFallbackReason = `Solar05 Bloom: ${failureMessage(error)}`;
        bloom.dispose();
        bloom = null;
      }
    },
    getDiagnostics(): Solar05AssetControllerDiagnostics {
      const visualState = star?.getVisualState();
      return {
        status,
        loadMs,
        ownerId: currentRequest?.hotspotId ?? "",
        requestSequence,
        drawCalls: visualState?.drawCalls ?? 0,
        bloomDrawCalls: visualState?.bloomDrawCalls ?? 0,
        fallbackReason: [fallbackReason, bloomFallbackReason].filter(Boolean).join(" | "),
        geometryDelta: Math.max(0, renderer.info.memory.geometries - initialGeometries),
        textureDelta: Math.max(0, renderer.info.memory.textures - initialTextures),
        released,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      loadGeneration += 1;
      nativeStar?.setOpacity(lastBaseOpacity);
      star?.object.removeFromParent();
      star?.dispose();
      bloom?.dispose();
      star = null;
      bloom = null;
      if (assets) disposeSolar04Assets(assets);
      else if (loading) disposeSolar04Assets();
      assets = null;
      loading = null;
      ownerRoot = null;
      nativeStar = null;
      currentRequest = null;
      released = true;
      status = "disposed";
    },
  };
}
