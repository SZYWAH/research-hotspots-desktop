import * as THREE from "three";
import type { ResolvedAgentGalaxyEntity } from "../../lib/agentGalaxyFlowContract";
import type { AgentImmersiveBackgroundHotspotV2, App17GalaxyHotspotPoint } from "../../types";
import { createPaper03AssetController } from "./createPaper03AssetController";
import { createSolar05AssetController } from "./createSolar05AssetController";
import { GALAXY_SHARED_CLOSEUP_ASSET_MODE, type GalaxyDetailedAssetMode } from "./galaxyDetailedAssets";
import type { Paper03InspectionVisualFrame } from "./paper03/createPaper03InspectionVisual";

type NativeHotspotStar = {
  object: THREE.Group;
  setOpacity(opacity: number): void;
  setFocusAttenuation(attenuation: number): void;
  setAnimation(timeSeconds: number, motionStrength: number): void;
  updateProjection(camera: THREE.PerspectiveCamera, width: number, height: number): boolean;
  dispose(): void;
};
type NativePaperStar = {
  object: THREE.Group;
  configure(configuration: {
    paperId: string; bodyColor: string; haloColor: string; representative: boolean; representativeRank: number;
  }): void;
  setVisual(frame: Paper03InspectionVisualFrame & { camera: THREE.PerspectiveCamera }): void;
  dispose(): void;
};
export type AgentCloseupStarFrame = {
  entity: ResolvedAgentGalaxyEntity;
  sourceSnapshotId: string;
  hotspot?: AgentImmersiveBackgroundHotspotV2;
  worldPosition: THREE.Vector3;
  diameterCssPx: number;
  blend: number;
  nowMs: number;
  timeSeconds: number;
  motionStrength: number;
  width: number;
  height: number;
  pixelRatio: number;
};

/** One selected near-star owner, borrowing the existing Canvas/scene/RAF.
 * No new texture/model is authored, and nothing loads for idle/far points.
 * Native fallbacks are the exact scientific-map factories, not approximations.
 */
export function createAgentCloseupStarController(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  factories: {
    hotspot: (hotspot: App17GalaxyHotspotPoint) => NativeHotspotStar;
    paper: () => NativePaperStar;
  },
  mode: GalaxyDetailedAssetMode = GALAXY_SHARED_CLOSEUP_ASSET_MODE,
) {
  const object = new THREE.Group();
  object.name = "agent-shared-near-star";
  object.visible = false;
  const hotspotRoot = new THREE.Group();
  object.add(hotspotRoot);
  const paper = createPaper03AssetController(mode, renderer, camera);
  const solar = createSolar05AssetController(mode, renderer, scene, camera);
  object.add(paper.object);
  let nativeHotspot: NativeHotspotStar | null = null;
  let nativePaper: NativePaperStar | null = null;
  let ownerId = "";
  let ownerKind: "paper" | "hotspot" | "none" = "none";
  let ownerSnapshotId = "";
  let ownerOpacity = 0;
  let disposed = false;
  const viewPosition = new THREE.Vector3();

  const releaseNative = () => {
    nativeHotspot?.object.removeFromParent(); nativeHotspot?.dispose(); nativeHotspot = null;
    nativePaper?.object.removeFromParent(); nativePaper?.dispose(); nativePaper = null;
  };
  const clear = (nowMs: number) => {
    if (disposed) return;
    if (ownerKind !== "none") { paper.cancel(); solar.deactivate(nowMs); }
    ownerId = ""; ownerKind = "none"; ownerSnapshotId = ""; ownerOpacity = 0;
    object.visible = false;
  };
  const state = () => ({
    ownerId, kind: ownerKind, ownerOpacity,
    assetStatus: ownerKind === "hotspot" ? solar.getDiagnostics().status
      : ownerKind === "paper" ? paper.getDiagnostics().status : "idle",
    fallbackReason: ownerKind === "hotspot" ? solar.getDiagnostics().fallbackReason
      : ownerKind === "paper" ? paper.getDiagnostics().fallbackReason : "",
  });

  return {
    object,
    clear,
    update(frame: AgentCloseupStarFrame) {
      if (disposed) return state();
      const { entity, width, height, nowMs } = frame;
      viewPosition.copy(frame.worldPosition).applyMatrix4(camera.matrixWorldInverse);
      const depth = -viewPosition.z;
      const valid = entity.membership !== "missing" && Boolean(entity.entityId)
        && frame.sourceSnapshotId === entity.sourceSnapshotId
        && Number.isFinite(frame.diameterCssPx) && Number.isFinite(frame.blend)
        && frame.worldPosition.toArray().every(Number.isFinite)
        && width > 0 && height > 0 && depth > camera.near && depth < camera.far;
      const nextOpacity = valid ? THREE.MathUtils.clamp(frame.blend, 0, 1)
        * THREE.MathUtils.smoothstep(frame.diameterCssPx, 12, 32) : 0;
      if (nextOpacity <= 0.002) { clear(nowMs); return state(); }

      if (ownerId !== entity.entityId || ownerKind !== entity.kind || ownerSnapshotId !== frame.sourceSnapshotId) {
        clear(nowMs); releaseNative();
        ownerId = entity.entityId; ownerKind = entity.kind; ownerSnapshotId = frame.sourceSnapshotId;
        if (entity.kind === "hotspot") {
          // Only fallback appearance metadata; no source coordinates are copied or rewritten.
          nativeHotspot = factories.hotspot({
            id: ownerId, field: entity.field ?? frame.hotspot?.field ?? "", topicId: 0,
            title: entity.title ?? "", label: entity.title ?? "", summary: "", trend: "Stable",
            paperCount: frame.hotspot?.paperCount ?? 0, x: 0, y: 0, z: 0,
            color: entity.color ?? frame.hotspot?.color ?? "#dbe9ff", size: 1, keywords: [],
          });
          hotspotRoot.add(nativeHotspot.object);
          solar.activate(ownerId, hotspotRoot, nativeHotspot, nowMs);
        } else {
          const configuration = { paperId: ownerId, bodyColor: entity.color ?? "#dbe9ff",
            haloColor: entity.color ?? "#b6cfff", representative: false, representativeRank: -1 };
          nativePaper = factories.paper(); nativePaper.configure(configuration);
          object.add(nativePaper.object);
          paper.request({ ...configuration, canonicalId: ownerId, hotspotId: entity.hotspotId ?? "" });
        }
      }

      ownerOpacity = nextOpacity;
      object.visible = true;
      hotspotRoot.visible = entity.kind === "hotspot";
      const visibleWorldHeight = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
      const worldDiameter = frame.diameterCssPx * visibleWorldHeight / height;
      hotspotRoot.position.copy(frame.worldPosition);
      hotspotRoot.scale.setScalar(worldDiameter / 0.76); // shared system-star diameter .38 * 2
      object.updateMatrixWorld(true);
      nativeHotspot?.setOpacity(ownerOpacity);
      nativeHotspot?.setFocusAttenuation(1);
      nativeHotspot?.setAnimation(frame.timeSeconds, frame.motionStrength);
      nativeHotspot?.updateProjection(camera, width, height);
      solar.update(nowMs, width, height, frame.pixelRatio, entity.kind === "hotspot" ? ownerOpacity : 0,
        1, frame.timeSeconds, frame.motionStrength);
      if (entity.kind === "paper") {
        const visualFrame = { worldPosition: frame.worldPosition, camera, viewportWidth: width,
          viewportHeight: height, inspectionBlend: ownerOpacity, compactDiameter: 4.8,
          worldDiameter, targetBodyDiameterPx: frame.diameterCssPx, compactLod: 1,
          centered: false, fullscreen: false, wideLayout: width >= 1280,
          timeSeconds: frame.timeSeconds, motionStrength: frame.motionStrength,
          targetId: ownerId, journeyState: "focused" };
        const authored = paper.setVisual(nowMs, visualFrame);
        nativePaper?.setVisual({ ...visualFrame, inspectionBlend: ownerOpacity * authored.nativeOpacity });
      }
      return state();
    },
    renderAfterHost() {
      if (!disposed && object.visible && ownerKind === "hotspot") solar.renderBloomOverlay();
    },
    getState: state,
    dispose() {
      if (disposed) return;
      clear(0); disposed = true;
      paper.dispose(); solar.dispose(); releaseNative(); object.removeFromParent();
    },
  };
}
