import * as THREE from "three";

import {
  isGalaxyDetailedAssetGenerationCurrent,
  type GalaxyDetailedVisualRequest,
} from "../../lib/galaxyDetailedAssetOwnership";
import type { GalaxyDetailedAssetMode, GalaxyDetailedAssetStatus } from "./galaxyDetailedAssets";
import {
  createPaper03InspectionVisual,
  type Paper03InspectionVisualConfiguration,
  type Paper03InspectionVisualFrame,
  type Paper03InspectionVisualState,
} from "./paper03/createPaper03InspectionVisual";
import {
  disposePaper03Assets,
  loadPaper03Assets,
  type Paper03Assets,
} from "./paper03/paperStarAssets";

const PAPER03_HANDOFF_MS = 320;

export type Paper03AssetRequest = Paper03InspectionVisualConfiguration & {
  canonicalId: string;
  hotspotId: string;
};

export type Paper03AssetControllerDiagnostics = {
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
 * Canvas-scoped Paper03 owner. It borrows the host renderer/camera and never
 * creates a renderer, canvas, animation frame or timer.
 */
export function createPaper03AssetController(
  mode: GalaxyDetailedAssetMode,
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
) {
  const object = new THREE.Group();
  object.name = "sidera-paper03-asset-bridge";
  let status: GalaxyDetailedAssetStatus = mode === "blender-r0" ? "idle" : "disabled";
  let assets: Paper03Assets | null = null;
  let visual: ReturnType<typeof createPaper03InspectionVisual> | null = null;
  let currentRequest: GalaxyDetailedVisualRequest | null = null;
  let currentConfiguration: Paper03AssetRequest | null = null;
  let requestSequence = 0;
  let loadGeneration = 0;
  let loading: Promise<void> | null = null;
  let loadStartedAt = 0;
  let loadMs = 0;
  let activationStartedAt = 0;
  let handoffBlend = 0;
  let fallbackReason = "";
  let disposed = false;
  let released = false;
  const initialGeometries = renderer.info.memory.geometries;
  const initialTextures = renderer.info.memory.textures;

  const compileVisual = async (candidate: ReturnType<typeof createPaper03InspectionVisual>) => {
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

  const configureCurrent = () => {
    if (!visual || !currentRequest || !currentConfiguration || disposed) return;
    visual.configure({
      ...currentConfiguration,
      requestId: currentRequest.requestSequence,
    });
    activationStartedAt = performance.now();
    handoffBlend = 0;
    status = "ready";
  };

  const ensureLoaded = () => {
    if (mode !== "blender-r0" || disposed || visual || loading) return;
    const generation = ++loadGeneration;
    loadStartedAt = performance.now();
    status = "loading";
    fallbackReason = "";
    loading = loadPaper03Assets()
      .then(async (loaded) => {
        if (!isGalaxyDetailedAssetGenerationCurrent(loadGeneration, generation, disposed)) {
          disposePaper03Assets(loaded);
          return;
        }
        const candidate = createPaper03InspectionVisual(loaded);
        object.add(candidate.object);
        try {
          await compileVisual(candidate);
        } catch (error) {
          candidate.object.removeFromParent();
          candidate.dispose();
          disposePaper03Assets(loaded);
          throw error;
        }
        if (!isGalaxyDetailedAssetGenerationCurrent(loadGeneration, generation, disposed)) {
          candidate.object.removeFromParent();
          candidate.dispose();
          disposePaper03Assets(loaded);
          return;
        }
        assets = loaded;
        visual = candidate;
        loadMs = performance.now() - loadStartedAt;
        configureCurrent();
      })
      .catch((error) => {
        if (!isGalaxyDetailedAssetGenerationCurrent(loadGeneration, generation, disposed)) return;
        status = "fallback";
        fallbackReason = `Paper03: ${failureMessage(error)}`;
        loadMs = performance.now() - loadStartedAt;
      })
      .finally(() => {
        if (generation === loadGeneration) loading = null;
      });
  };

  return {
    object,
    request(configuration: Paper03AssetRequest): GalaxyDetailedVisualRequest | null {
      if (mode !== "blender-r0" || disposed) return null;
      requestSequence += 1;
      currentRequest = {
        paperId: configuration.paperId,
        canonicalId: configuration.canonicalId,
        hotspotId: configuration.hotspotId,
        requestSequence,
      };
      currentConfiguration = { ...configuration };
      handoffBlend = 0;
      if (visual) configureCurrent();
      else ensureLoaded();
      return { ...currentRequest };
    },
    cancel(): void {
      if (disposed) return;
      requestSequence += 1;
      currentRequest = null;
      currentConfiguration = null;
      handoffBlend = 0;
      if (visual) visual.object.visible = false;
      if (status === "ready") status = "idle";
    },
    setVisual(
      now: number,
      frame: Paper03InspectionVisualFrame,
    ): { nativeOpacity: number; visualState: Paper03InspectionVisualState | null } {
      if (!visual || !currentRequest || status !== "ready" || disposed) {
        return { nativeOpacity: 1, visualState: null };
      }
      handoffBlend = smoothUnit((now - activationStartedAt) / PAPER03_HANDOFF_MS);
      visual.setVisual({
        ...frame,
        inspectionBlend: frame.inspectionBlend * handoffBlend,
        targetId: currentRequest.paperId,
        requestId: currentRequest.requestSequence,
      });
      return {
        nativeOpacity: 1 - handoffBlend,
        visualState: visual.getVisualState(),
      };
    },
    getVisualState(): Paper03InspectionVisualState | null {
      return visual?.getVisualState() ?? null;
    },
    getDiagnostics(): Paper03AssetControllerDiagnostics {
      const state = visual?.getVisualState();
      return {
        status,
        loadMs,
        ownerId: currentRequest?.canonicalId || currentRequest?.paperId || "",
        requestSequence,
        drawCalls: state?.drawCalls ?? 0,
        bloomDrawCalls: state?.bloomDrawCalls ?? 0,
        fallbackReason,
        geometryDelta: Math.max(0, renderer.info.memory.geometries - initialGeometries),
        textureDelta: Math.max(0, renderer.info.memory.textures - initialTextures),
        released,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      loadGeneration += 1;
      currentRequest = null;
      currentConfiguration = null;
      visual?.object.removeFromParent();
      visual?.dispose();
      visual = null;
      if (assets) disposePaper03Assets(assets);
      assets = null;
      loading = null;
      object.clear();
      object.removeFromParent();
      released = true;
      status = "disposed";
    },
  };
}
