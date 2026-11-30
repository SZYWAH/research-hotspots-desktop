import { onlineSourceNeedsDraftConfirmation } from "../lib/agentInstitution";
import { useConversationDraft } from "./useConversationDraft";
import { AgentReferenceFocusNotice, describeAgentReferenceFocus } from "./AgentReferenceFocusNotice";
import type { PiConversationActivity } from "../lib/piConversationRuntime";
import {
  Archive,
  ArrowLeft,
  Atom,
  BookOpen,
  Check,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Eye,
  History,
  Maximize2,
  MessageSquareText,
  Minimize2,
  MoreHorizontal,
  Orbit,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  resolveSideraComposerHeight,
  SIDERA_COMPOSER_TEXTAREA_MIN_HEIGHT_PX,
} from "../lib/sideraComposerLayout";

import type {
  AgentImmersiveBackgroundPayloadV2,
  AiSettings,
  App17GalaxyPayload,
  Hotspot,
  Paper,
  Project,
} from "../types";
import {
  getPapersByIds,
  getV20GalaxyPayload,
  loadAgentImmersiveBackground,
  resolveAgentDualFocusScene,
} from "../lib/desktop";
import {
  createIdleAgentDualFocusRuntime,
  normalizeAgentDualFocusIntent,
  validateAgentDualFocusScene,
  type AgentDualFocusIntent,
  type AgentDualFocusPresentation,
  type AgentDualFocusRelation,
  type AgentDualFocusRuntimeSnapshot,
} from "../lib/agentDualFocus";
import type {
  AgentGalaxyFocusIntent,
} from "../lib/agentGalaxyFlowContract";
import {
  agentImmersiveLayoutVersion,
  type AgentImmersiveStyle,
} from "../lib/agentImmersiveStarRiver";
import {
  buildSideraCarouselWindow,
  chooseSideraFallbackSide,
  isSideraMessageFocusReady,
  membershipLabel,
  normalizeSideraReferences,
  resolveSideraInitialIndex,
  resolveSideraFocusComposition,
  type SideraAnswerEntityReference,
  type SideraAnswerResolution,
  type SideraAssistantMessage,
  type SideraConversationTurn,
  type SideraFocusSession,
  type SideraFocusComposition,
  type SideraResolvedReference,
} from "../lib/sideraFocus";
import type {
  SideraConversationSummary,
} from "../lib/sideraConversations";
import type {
  SideraSessionStats,
  SideraToolApprovalRequest,
} from "../lib/sideraPi";
import type {
  AgentTheoryReturnProgressSnapshot,
  GalaxyCameraPose,
} from "./App17GalaxyCanvas";
import {
  AgentImmersiveStarfieldCanvas,
  type AgentImmersiveFlowCheckpointV1,
  type AgentImmersiveFlowMetrics,
} from "./AgentImmersiveStarfieldCanvas";
import {
  AgentTheoryBackgroundCanvas,
  type AgentTheoryNavigationRequest,
  type AgentTheoryNavigationSnapshot,
} from "./AgentTheoryBackgroundCanvas";
import { SideraMarkdown } from "./SideraMarkdown";
import { AgentResearchToolLauncher } from "./AgentResearchToolLauncher";
import "./AgentDualBackgroundPage.css";
import "./agentResearchWorkspace.css";
import { agentResearchPromptContext, type AgentResearchContext, type AgentToolKind } from "../lib/agentResearchWorkspace";
import { acceptAgentReadingDraft, isAgentReadingDraftCurrent, receiveAgentReadingDraft,
  type AgentReadingDraftIntent, type AgentReadingOrigin } from "../lib/agentReadingActions";
import { AgentReadingDraftConfirm } from "./AgentReadingDraftConfirm";
import { useConversationViewportContinuity } from "./useConversationViewportContinuity";

export type {
  SideraAnswerEntityReference,
  SideraAssistantMessage,
  SideraConversationTurn,
} from "../lib/sideraFocus";

export type AgentBackgroundMode = "immersive" | "theory";

export type TheoryAvailabilityState =
  | "idle"
  | "checking"
  | "not-ready"
  | "failed";

export type AgentBackgroundSessionState = {
  mode: AgentBackgroundMode;
  immersiveSeed: string;
  immersiveElapsedSeconds: number;
  immersiveStyle?: AgentImmersiveStyle;
  theoryCameraPose?: GalaxyCameraPose;
};

export type AgentPromptSubmitEvent = {
  text: string;
  backgroundMode: AgentBackgroundMode;
  submittedAtMs: number;
  readingContext?: import("../lib/documentReaderContract").SideraReadingContextScope;
  researchContext?: import("../lib/agentResearchWorkspace").PaperResearchContext;
  institutionContext?: import("../lib/agentInstitution").InstitutionContext;
  researchScopeLabel?: string;
  researchWorkspaceKey?: string;
};

export type SideraShellPresentation = "agent" | "workbench" | "suspended";

type AgentDualBackgroundPageProps = {
  workspaceMemory?: import("../lib/agentWorkspaceMemory").AgentWorkspaceMemory;
  researchWorkspaceKey?: string;
  researchScopeRestoreIssue?: string;
  settings: AiSettings;
  activeProject: Project;
  hotspots?: Hotspot[];
  onOpenRunCenter?: () => void;
  onOpenPipeline?: () => void;
  navigationOpen?: boolean;
  onCloseNavigation?: () => void;
  onPromptSubmit?: (event: AgentPromptSubmitEvent) => void;
  conversationTurns?: SideraConversationTurn[];
  conversationGenerating?: boolean;
  conversationActivities?: Record<string, PiConversationActivity>;
  conversationError?: string;
  conversations?: SideraConversationSummary[];
  activeConversationId?: string;
  conversationLoading?: boolean;
  sessionStats?: SideraSessionStats | null;
  toolApproval?: SideraToolApprovalRequest | null;
  onNewConversation?: () => void;
  onSelectConversation?: (conversationId: string) => void;
  onRenameConversation?: (conversationId: string, title: string) => void;
  onArchiveConversation?: (conversationId: string) => void;
  onRestoreConversation?: (conversationId: string) => void;
  onDeleteConversation?: (conversationId: string) => void;
  onDecideToolApproval?: (decision: "approved" | "rejected") => void;
  onStopGeneration?: () => void;
  onOpenSettings?: () => void;
  onOpenPaperDetail?: (paperId: string, title?: string) => void;
  onOpenHotspotDetail?: (hotspotId: string) => void;
  onOpenDocumentEvidence?: (reference: SideraAnswerEntityReference) => void;
  onOpenInstitutionEvidence?: (reference: SideraAnswerEntityReference) => void;
  onInitialReady?: () => void;
  onInitialError?: (message: string) => void;
  forceStaticBackground?: boolean;
  shellPresentation?: SideraShellPresentation;
  windowGeometryTransitionActive?: boolean;
  backgroundSuspended?: boolean;
  toolWorkspaceOpen?: boolean;
  toolWorkspaceExpanded?: boolean;
  toolIntentNonce?: number;
  retainToolPanel?: boolean;
  toolPanel?: (showConversation: () => void, active: boolean) => ReactNode;
  onOpenTool?: (tool: AgentToolKind) => void;
  onCloseTools?: () => void;
  onExitToolExpanded?: () => void;
  researchContext?: AgentResearchContext | null;
  onClearResearchContext?: () => void;
  readingDraftIntent?: AgentReadingDraftIntent | null;
  readingDraftOrigin?: AgentReadingOrigin;
  onAcceptReadingDraft?: (intent: AgentReadingDraftIntent) => boolean;
  onReadingDraftIntentHandled?: (nonce: number) => void;
  institutionSourceRequestNonce?: number;
  onChooseInstitutionSource?: () => void;
};

const MODE_STORAGE_KEY = "research-agent:background-mode:v2";
const IMMERSIVE_STYLE_STORAGE_KEY = "research-agent:immersive-style:v1";
const SESSION_SEED_STORAGE_KEY = "research-agent:immersive-session-seed:v2";
const SIDERA_SESSION_STORAGE_PREFIX = "research-agent:sidera-session:v1";
const SIDERA_DIALOG_FADE_OUT_MS = 140;
const SIDERA_DIALOG_GEOMETRY_FALLBACK_MS = 500;
const SIDERA_DIALOG_FADE_IN_MS = 180;
const SIDERA_WINDOW_RESIZE_QUIET_MS = 120;
const SIDERA_WINDOW_RESIZE_FALLBACK_MS = 900;
const SIDERA_BACKGROUND_PAYLOAD_DEADLINE_MS = 15_000;
const SIDERA_WORKBENCH_RENDER_BUDGET_FPS = 24;

class TheoryBackgroundNotReadyError extends Error {}

class AgentBackgroundPayloadStaleError extends Error {}

type TheoryAvailability = {
  state: TheoryAvailabilityState;
  message: string;
};

type AgentBackgroundFailure = {
  mode: AgentBackgroundMode;
  stage: "payload" | "renderer";
  message: string;
};

type AgentPayloadProjectIdentity = Readonly<{
  projectKey: string;
  generation: number;
}>;

async function waitForBackgroundPayload<T>(
  mode: AgentBackgroundMode,
  operation: Promise<T>,
) {
  let deadlineTimer = 0;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        deadlineTimer = window.setTimeout(() => {
          reject(new Error(
            `SIDERA_AGENT_BACKGROUND_PAYLOAD_TIMEOUT:${mode}:${SIDERA_BACKGROUND_PAYLOAD_DEADLINE_MS}ms`,
          ));
        }, SIDERA_BACKGROUND_PAYLOAD_DEADLINE_MS);
      }),
    ]);
  } finally {
    window.clearTimeout(deadlineTimer);
  }
}

type SideraDialogMotionPhase =
  | "visible"
  | "fading-out"
  | "geometry"
  | "settling"
  | "fading-in";

function sideraPrefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function waitForSideraDelay(milliseconds: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

function waitForSideraPaintFrames(count: number) {
  return new Promise<void>((resolve) => {
    const step = (remaining: number) => {
      if (remaining <= 0) {
        resolve();
        return;
      }
      window.requestAnimationFrame(() => step(remaining - 1));
    };
    step(count);
  });
}

function readBackgroundMode(): AgentBackgroundMode {
  try {
    return window.localStorage.getItem(MODE_STORAGE_KEY) === "theory"
      ? "theory"
      : "immersive";
  } catch {
    return "immersive";
  }
}

function readImmersiveStyle(): AgentImmersiveStyle {
  try {
    return window.localStorage.getItem(IMMERSIVE_STYLE_STORAGE_KEY) === "random-field"
      ? "random-field"
      : "star-river";
  } catch {
    return "star-river";
  }
}

function createSessionSeed() {
  if (import.meta.env.DEV) {
    const fixedSeed = new URLSearchParams(window.location.search)
      .get("immersiveSeed")
      ?.trim();
    if (fixedSeed) return fixedSeed;
  }
  try {
    const existing = window.sessionStorage.getItem(SESSION_SEED_STORAGE_KEY);
    if (existing) return existing;
    const values = new Uint32Array(4);
    window.crypto.getRandomValues(values);
    const seed = Array.from(values, (value) => value.toString(16).padStart(8, "0"))
      .join("");
    window.sessionStorage.setItem(SESSION_SEED_STORAGE_KEY, seed);
    return seed;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

function readElapsedSeconds(key: string) {
  try {
    const value = Number(window.sessionStorage.getItem(key));
    return Number.isFinite(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function float32ToBase64(values: Float32Array) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
    binary += String.fromCharCode(...chunk);
  }
  return window.btoa(binary);
}

function base64ToFloat32(value: string) {
  const binary = window.atob(value);
  if (binary.length % Float32Array.BYTES_PER_ELEMENT !== 0) {
    throw new Error("invalid-flow-checkpoint-byte-length");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Float32Array(bytes.buffer);
}

function readFlowCheckpoint(
  key: string,
  sessionSeed: string,
): AgentImmersiveFlowCheckpointV1 | undefined {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return undefined;
    const stored = JSON.parse(raw) as {
      sessionSeed?: string;
      style?: AgentImmersiveStyle;
      layoutVersion?: string;
      stepIndex?: number;
      textureWidth?: number;
      textureHeight?: number;
      positions?: string;
      velocities?: string;
      backend?: "gpgpu" | "analytic-fallback";
    };
    if (
      stored.sessionSeed !== sessionSeed
      || !Number.isFinite(stored.stepIndex)
      || !Number.isFinite(stored.textureWidth)
      || !Number.isFinite(stored.textureHeight)
      || typeof stored.positions !== "string"
      || typeof stored.velocities !== "string"
    ) {
      return undefined;
    }
    return {
      sessionSeed,
      style: stored.style,
      layoutVersion: stored.layoutVersion,
      stepIndex: Math.max(0, Math.floor(stored.stepIndex ?? 0)),
      textureWidth: Math.max(1, Math.floor(stored.textureWidth ?? 1)),
      textureHeight: Math.max(1, Math.floor(stored.textureHeight ?? 1)),
      positions: base64ToFloat32(stored.positions),
      velocities: base64ToFloat32(stored.velocities),
      backend: stored.backend,
    };
  } catch {
    return undefined;
  }
}

function writeFlowCheckpoint(
  key: string,
  checkpoint: AgentImmersiveFlowCheckpointV1,
) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({
      sessionSeed: checkpoint.sessionSeed,
      style: checkpoint.style,
      layoutVersion: checkpoint.layoutVersion,
      stepIndex: checkpoint.stepIndex,
      textureWidth: checkpoint.textureWidth,
      textureHeight: checkpoint.textureHeight,
      positions: float32ToBase64(checkpoint.positions),
      velocities: float32ToBase64(checkpoint.velocities),
      backend: checkpoint.backend,
    }));
  } catch {
    // The in-memory checkpoint remains available for the current mounted page.
  }
}

function readTheoryCameraPose(key: string): GalaxyCameraPose | undefined {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return undefined;
    const pose = JSON.parse(raw) as GalaxyCameraPose;
    if (
      !Array.isArray(pose.center)
      || pose.center.length !== 3
      || !pose.center.every(Number.isFinite)
      || !Number.isFinite(pose.distance)
      || !Number.isFinite(pose.azimuth)
      || !Number.isFinite(pose.elevation)
    ) {
      return undefined;
    }
    return pose;
  } catch {
    return undefined;
  }
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

function parseFocusEntityIds(value: string) {
  return value
    .split(/[\s,，;；]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

type StoredSideraSession = {
  messageId: string;
  entityId: string;
  side: "left" | "right";
  backgroundMode: AgentBackgroundMode;
  dialogCollapsed: boolean;
  devMessages: SideraAssistantMessage[];
};

function readStoredSideraSession(key: string): StoredSideraSession | null {
  try {
    const value = JSON.parse(
      window.sessionStorage.getItem(key) ?? "null",
    ) as StoredSideraSession | null;
    if (
      !value
      || typeof value.messageId !== "string"
      || typeof value.entityId !== "string"
      || (value.side !== "left" && value.side !== "right")
      || (value.backgroundMode !== "immersive" && value.backgroundMode !== "theory")
      || !Array.isArray(value.devMessages)
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function writeStoredSideraSession(
  key: string,
  value: StoredSideraSession | null,
) {
  try {
    if (!value) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Session continuity is best effort and must not block the starfield.
  }
}

function compactText(value: string | undefined, maximumLength: number) {
  const normalized = value?.replace(/\s+/gu, " ").trim() ?? "";
  if (normalized.length <= maximumLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maximumLength - 1)).trimEnd()}…`;
}

function referenceLabel(reference: SideraAnswerEntityReference) {
  if (reference.kind === "institution-abstract") return "在线摘要";
  if (reference.kind === "document-anchor") {
    return reference.pageIndex === undefined
      ? "文档"
      : `第 ${reference.pageIndex + 1} 页`;
  }
  return reference.kind === "paper" ? "论文" : "热点";
}

function assistantStatusLabel(message: SideraAssistantMessage) {
  if (message.status === "cancelled") return "已停止";
  if (message.status === "interrupted") return "异常退出时已中断";
  if (message.status === "failed") return "回答失败";
  if (message.status !== "streaming") return "回答完成";
  switch (message.toolStage) {
    case "reading-library-overview": return "正在读取本地文献库概况";
    case "searching-local-papers": return "正在检索本地文献";
    case "searching-institution-papers": return "正在检索武大在线资源";
    case "awaiting-institution-auth": return "等待机构登录，完成后继续本轮";
    case "reading-institution-abstracts": return "正在读取机构摘要";
    case "verifying-institution-evidence": return "正在核对摘要引用";
    case "summarizing-existing-evidence": return "正在整理已取得证据";
    case "reading-evidence": return "正在读取证据";
    case "reading-files": return "正在读取文件";
    case "reading-web": return "正在读取网页";
    case "awaiting-tool-approval": return "等待工具审批";
    case "using-tools": return "正在使用工具";
    case "synthesizing": return "正在组织回答";
    default: return "回答中";
  }
}

export function AgentDualBackgroundPage({
  workspaceMemory,
  researchWorkspaceKey,
  researchScopeRestoreIssue = "",
  settings,
  activeProject,
  hotspots = [],
  onOpenRunCenter,
  onOpenPipeline,
  navigationOpen = false,
  onCloseNavigation,
  onPromptSubmit,
  conversationTurns = [],
  conversationGenerating = false,
  conversationActivities = {},
  conversationError = "",
  conversations = [],
  activeConversationId,
  conversationLoading = false,
  sessionStats,
  toolApproval,
  onNewConversation,
  onSelectConversation,
  onRenameConversation,
  onArchiveConversation,
  onRestoreConversation,
  onDeleteConversation,
  onDecideToolApproval,
  onStopGeneration,
  onOpenSettings,
  onOpenPaperDetail,
  onOpenHotspotDetail,
  onOpenDocumentEvidence,
  onInitialReady,
  onInitialError,
  forceStaticBackground = false,
  shellPresentation = "agent",
  windowGeometryTransitionActive = false,
  backgroundSuspended = false,
  toolWorkspaceOpen = false,
  toolWorkspaceExpanded = false,
  toolIntentNonce = 0,
  retainToolPanel = false,
  toolPanel,
  onOpenTool,
  onCloseTools,
  onExitToolExpanded,
  researchContext,
  onClearResearchContext,
  readingDraftIntent,
  readingDraftOrigin,
  onAcceptReadingDraft,
  onReadingDraftIntentHandled,
  onOpenInstitutionEvidence,
  institutionSourceRequestNonce = 0,
  onChooseInstitutionSource,
}: AgentDualBackgroundPageProps) {
  const backgroundPresentation = backgroundSuspended ? "suspended" : shellPresentation;
  const [toolView, setToolView] = useState<"conversation" | "tool">("tool");
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const [narrowTools, setNarrowTools] = useState(() => window.innerWidth < 1280);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1279px)");
    const update = () => setNarrowTools(query.matches);
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const developmentFixturesEnabled = useMemo(() => {
    if (!import.meta.env.DEV) return false;
    const review = new URLSearchParams(window.location.search).get("visual-review") ?? "";
    return review.startsWith("agent-") || review === "agent";
  }, []);
  const projectKey = `${settings.databaseDir}\u0000${activeProject.id}`;
  const sessionSeed = useMemo(createSessionSeed, []);
  const elapsedStorageKeys = useMemo(() => ({
    "random-field": `research-agent:immersive-elapsed:v2:${activeProject.id}:${sessionSeed}`,
    "star-river": `research-agent:immersive-elapsed:star-river-v1:${activeProject.id}:${sessionSeed}`,
  }), [activeProject.id, sessionSeed]);
  const flowCheckpointStorageKeys = useMemo(() => ({
    "random-field": `research-agent:immersive-flow-checkpoint:v1:${activeProject.id}:${sessionSeed}`,
    "star-river": `research-agent:immersive-flow-checkpoint:star-river-v1:${activeProject.id}:${sessionSeed}`,
  }), [activeProject.id, sessionSeed]);
  const flowFallbackStorageKey = useMemo(
    () => `research-agent:immersive-flow-fallback:v1:${activeProject.id}:${sessionSeed}`,
    [activeProject.id, sessionSeed],
  );
  const theoryPoseStorageKey = useMemo(
    () => `research-agent:theory-pose:v3-agent-depth:${activeProject.id}`,
    [activeProject.id],
  );
  const sideraSessionStorageKey = useMemo(
    () => `${SIDERA_SESSION_STORAGE_PREFIX}:${activeProject.id}`,
    [activeProject.id],
  );
  const storedSideraSession = useMemo(
    () => readStoredSideraSession(sideraSessionStorageKey),
    [sideraSessionStorageKey],
  );
  const initialMode = useMemo(readBackgroundMode, []);
  const initialImmersiveStyle = useMemo(readImmersiveStyle, []);
  const [preferredMode, setPreferredMode] =
    useState<AgentBackgroundMode>(initialMode);
  const [immersiveStyle, setImmersiveStyle] =
    useState<AgentImmersiveStyle>(initialImmersiveStyle);
  const [mountedMode, setMountedMode] =
    useState<AgentBackgroundMode | null>(null);
  const [mountedImmersiveStyle, setMountedImmersiveStyle] =
    useState<AgentImmersiveStyle | null>(null);
  const [immersivePayload, setImmersivePayload] =
    useState<AgentImmersiveBackgroundPayloadV2 | null>(null);
  const [theoryPayload, setTheoryPayload] =
    useState<App17GalaxyPayload | null>(null);
  const [immersiveElapsedByStyle, setImmersiveElapsedByStyle] = useState<
    Record<AgentImmersiveStyle, number>
  >(() => ({
    "random-field": readElapsedSeconds(elapsedStorageKeys["random-field"]),
    "star-river": readElapsedSeconds(elapsedStorageKeys["star-river"]),
  }));
  const [forceAnalyticFallback, setForceAnalyticFallback] = useState(() => {
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("flowBackend") === "analytic") {
      return true;
    }
    try {
      return window.sessionStorage.getItem(flowFallbackStorageKey) === "1";
    } catch {
      return false;
    }
  });
  const [immersiveMetrics, setImmersiveMetrics] =
    useState<AgentImmersiveFlowMetrics | null>(null);
  const [maskVisible, setMaskVisible] = useState(true);
  const [switching, setSwitching] = useState(true);
  const [backgroundFailure, setBackgroundFailure] =
    useState<AgentBackgroundFailure | null>(null);
  const [theoryAvailability, setTheoryAvailability] =
    useState<TheoryAvailability>({ state: "idle", message: "" });
  const theoryAvailabilityVisible = theoryAvailability.state === "not-ready"
    || theoryAvailability.state === "failed";
  const [dynamicFallbackNotice, setDynamicFallbackNotice] = useState("");
  const [exploreTheory, setExploreTheory] = useState(false);
  const [theoryReturnActive, setTheoryReturnActive] = useState(false);
  const [theoryReturnPhase, setTheoryReturnPhase] = useState<
    AgentTheoryReturnProgressSnapshot["phase"]
  >("idle");
  const [theoryNavigation, setTheoryNavigation] =
    useState<AgentTheoryNavigationSnapshot>({
      level: "overview",
      explorationState: "overview",
      paperFocusState: "idle",
      transitioning: false,
    });
  const [theoryNavigationRequest, setTheoryNavigationRequest] =
    useState<AgentTheoryNavigationRequest>({
      kind: "return-overview",
      nonce: 0,
    });
  const [resetTheoryNonce, setResetTheoryNonce] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [draft, setDraft] = useConversationDraft(researchWorkspaceKey ?? projectKey, activeConversationId, workspaceMemory);
  const [pendingReadingDraft, setPendingReadingDraft] = useState<AgentReadingDraftIntent | null>(null);
  const [pendingInstitutionSource, setPendingInstitutionSource] = useState(false);
  const consumedInstitutionRequest = useRef(0);
  const consumedReadingNonceRef = useRef(0);
  const [devAssistantMessages, setDevAssistantMessages] =
    useState<SideraAssistantMessage[]>(() => (
      developmentFixturesEnabled ? storedSideraSession?.devMessages ?? [] : []
    ));
  const visibleConversationTurns = useMemo<SideraConversationTurn[]>(
    () => [
      ...conversationTurns,
      ...(developmentFixturesEnabled
        ? devAssistantMessages.map((assistant, index) => ({
            id: assistant.id,
            submittedAtMs: index,
            userText: "开发评审：聚焦指定的真实论文或热点。",
            assistant,
          }))
        : []),
    ],
    [conversationTurns, devAssistantMessages, developmentFixturesEnabled],
  );
  const visibleAssistantMessages = useMemo(
    () => visibleConversationTurns.map((turn) => turn.assistant),
    [visibleConversationTurns],
  );
  const [answerResolutions, setAnswerResolutions] =
    useState<Record<string, SideraAnswerResolution>>({});
  const [focusSession, setFocusSession] =
    useState<SideraFocusSession | null>(null);
  const [focusPresentation, setFocusPresentation] =
    useState<AgentDualFocusPresentation | null>(null);
  const [focusRuntime, setFocusRuntime] =
    useState<AgentDualFocusRuntimeSnapshot>(() => (
      createIdleAgentDualFocusRuntime(initialMode)
    ));
  const [focusPanelOpen, setFocusPanelOpen] = useState(false);
  const [focusEntityKind, setFocusEntityKind] =
    useState<AgentGalaxyFocusIntent["kind"]>("paper");
  const [focusEntityId, setFocusEntityId] =
    useState("project-default:openalex:W2582012066");
  const [focusEvidenceInput, setFocusEvidenceInput] = useState("");
  const [dialogCollapsed, setDialogCollapsed] = useState(
    () => visibleConversationTurns.length === 0
      ? true
      : storedSideraSession?.dialogCollapsed ?? false,
  );
  const [dialogMotionPhase, setDialogMotionPhase] =
    useState<SideraDialogMotionPhase>("visible");
  const [passiveWindowResizeActive, setPassiveWindowResizeActive] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<"active" | "archived">("active");
  const [historyQuery, setHistoryQuery] = useState("");
  const historyCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const historyOwnerKey = JSON.stringify([projectKey, activeConversationId ?? null]);
  const historyInteractionRef = useRef({ ownerKey: historyOwnerKey, revision: 0, open: historyOpen });
  if (historyInteractionRef.current.ownerKey !== historyOwnerKey) {
    historyInteractionRef.current = { ownerKey: historyOwnerKey,
      revision: historyInteractionRef.current.revision + 1, open: historyOpen };
  }
  historyInteractionRef.current.open = historyOpen;
  const filteredConversations = useMemo(() => {
    const query = historyQuery.trim().toLocaleLowerCase();
    return conversations.filter((conversation) => (
      conversation.status === historyTab
      && (!query || conversation.title.toLocaleLowerCase().includes(query))
    ));
  }, [conversations, historyQuery, historyTab]);
  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeConversationId) ?? null,
    [activeConversationId, conversations],
  );
  const [allObjectsMessageId, setAllObjectsMessageId] = useState("");
  const [focusPaperDetail, setFocusPaperDetail] = useState<Paper | null>(null);
  const [focusPaperDetailStatus, setFocusPaperDetailStatus] =
    useState<"idle" | "loading" | "ready" | "missing" | "error">("idle");
  const [pendingExploreAfterFocus, setPendingExploreAfterFocus] = useState(false);
  const focusPaperPresets = useMemo(() => {
    const sampled = immersivePayload?.papers[0]?.id;
    const sampledIds = new Set(
      immersivePayload?.papers.map((paper) => paper.id) ?? [],
    );
    const unsampledPaper = theoryPayload?.papers.find((paper) => (
      !sampledIds.has(paper.rawPaperId)
      && !sampledIds.has(paper.scopedPaperId)
    ));
    return {
      sampled,
      unsampled: unsampledPaper?.scopedPaperId ?? unsampledPaper?.rawPaperId,
    };
  }, [immersivePayload, theoryPayload]);
  const focusHotspotPresets = useMemo(() => {
    const hotspots = immersivePayload?.hotspots.slice().sort((left, right) => (
      left.paperCount - right.paperCount || left.id.localeCompare(right.id)
    )) ?? [];
    if (!hotspots.length) return [];
    return [
      { label: "small hotspot", hotspot: hotspots[0] },
      {
        label: "medium hotspot",
        hotspot: hotspots[Math.floor((hotspots.length - 1) / 2)],
      },
      { label: "large hotspot", hotspot: hotspots[hotspots.length - 1] },
    ];
  }, [immersivePayload]);
  const focusRevisionRef = useRef(0);
  const focusReleaseTimerRef = useRef(0);
  const answerResolutionRevisionRef = useRef(new Map<string, number>());
  const historyRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dialogMotionEpochRef = useRef(0);
  const dialogMotionPhaseRef = useRef<SideraDialogMotionPhase>("visible");
  const dialogMotionCleanupRef = useRef<() => void>(() => undefined);
  const restoredSideraSessionRef = useRef(false);
  const devMessageSequenceRef = useRef(0);
  const immersivePayloadRef = useRef(immersivePayload);
  const theoryPayloadRef = useRef(theoryPayload);
  const payloadProjectIdentityRef = useRef<AgentPayloadProjectIdentity>({
    projectKey,
    generation: 0,
  });
  const immersivePayloadIdentityRef = useRef<AgentPayloadProjectIdentity | null>(null);
  const theoryPayloadIdentityRef = useRef<AgentPayloadProjectIdentity | null>(null);
  const theoryPoseRef = useRef<GalaxyCameraPose | undefined>(
    readTheoryCameraPose(theoryPoseStorageKey),
  );

  useLayoutEffect(() => {
    if (payloadProjectIdentityRef.current.projectKey === projectKey) return;
    payloadProjectIdentityRef.current = {
      projectKey,
      generation: payloadProjectIdentityRef.current.generation + 1,
    };
  }, [projectKey]);

  useEffect(() => {
    dialogMotionEpochRef.current += 1;
    dialogMotionCleanupRef.current();
    dialogMotionPhaseRef.current = "visible";
    setDialogMotionPhase("visible");
    setHistoryOpen(false);
    setHistoryQuery("");
    setDialogCollapsed(toolWorkspaceOpen ? false : conversationTurns.length === 0);
  }, [activeConversationId]);
  const immersiveStyleRef = useRef<AgentImmersiveStyle>(initialImmersiveStyle);
  const flowCheckpointRefs = useRef<Record<
    AgentImmersiveStyle,
    AgentImmersiveFlowCheckpointV1 | undefined
  >>({
    "random-field": readFlowCheckpoint(
      flowCheckpointStorageKeys["random-field"],
      sessionSeed,
    ),
    "star-river": readFlowCheckpoint(
      flowCheckpointStorageKeys["star-river"],
      sessionSeed,
    ),
  });
  const mountedFlowCheckpointRef = useRef<
    AgentImmersiveFlowCheckpointV1 | undefined
  >(flowCheckpointRefs.current[initialImmersiveStyle]);
  const switchTokenRef = useRef(0);
  const revealTimerRef = useRef(0);
  const initialReadyReportedRef = useRef(false);
  const theoryAvailabilityTriggerRef = useRef<HTMLElement | null>(null);
  const theoryAvailabilityContinueRef = useRef<HTMLButtonElement | null>(null);
  const pageRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const evidenceCardRef = useRef<HTMLElement | null>(null);

  const updateDialogMotionPhase = useCallback((phase: SideraDialogMotionPhase) => {
    dialogMotionPhaseRef.current = phase;
    setDialogMotionPhase(phase);
  }, []);

  const waitForDialogGeometry = useCallback(() => (
    new Promise<void>((resolve) => {
      const dialog = dialogRef.current;
      if (!dialog || sideraPrefersReducedMotion()) {
        resolve();
        return;
      }

      let completed = false;
      let fallbackTimer = 0;
      let handleTransitionEnd: (event: TransitionEvent) => void;
      const finish = () => {
        if (completed) return;
        completed = true;
        window.clearTimeout(fallbackTimer);
        dialog.removeEventListener("transitionend", handleTransitionEnd);
        if (dialogMotionCleanupRef.current === finish) {
          dialogMotionCleanupRef.current = () => undefined;
        }
        resolve();
      };
      handleTransitionEnd = (event: TransitionEvent) => {
        if (
          event.target === dialog
          && ["top", "transform", "width"].includes(event.propertyName)
        ) {
          finish();
        }
      };
      fallbackTimer = window.setTimeout(finish, SIDERA_DIALOG_GEOMETRY_FALLBACK_MS);
      dialog.addEventListener("transitionend", handleTransitionEnd);
      dialogMotionCleanupRef.current = finish;
    })
  ), []);

  const runDialogGeometryTransition = useCallback(async (
    applyGeometryChange: () => void,
    skipFadeOut = false,
  ) => {
    if (dialogMotionPhaseRef.current !== "visible") return;

    const epoch = dialogMotionEpochRef.current + 1;
    dialogMotionEpochRef.current = epoch;
    dialogMotionCleanupRef.current();

    if (!skipFadeOut && !sideraPrefersReducedMotion()) {
      updateDialogMotionPhase("fading-out");
      await waitForSideraDelay(SIDERA_DIALOG_FADE_OUT_MS);
      if (dialogMotionEpochRef.current !== epoch) return;
    }

    updateDialogMotionPhase("geometry");
    const geometryComplete = waitForDialogGeometry();
    applyGeometryChange();
    await geometryComplete;
    if (dialogMotionEpochRef.current !== epoch) return;

    updateDialogMotionPhase("settling");
    await waitForSideraPaintFrames(sideraPrefersReducedMotion() ? 1 : 2);
    if (dialogMotionEpochRef.current !== epoch) return;

    updateDialogMotionPhase("fading-in");
    if (!sideraPrefersReducedMotion()) {
      await waitForSideraDelay(SIDERA_DIALOG_FADE_IN_MS);
      if (dialogMotionEpochRef.current !== epoch) return;
    }
    updateDialogMotionPhase("visible");
  }, [updateDialogMotionPhase, waitForDialogGeometry]);

  const requestDialogCollapsed = useCallback((
    nextCollapsed: boolean,
    skipFadeOut = false,
  ) => {
    if (nextCollapsed === dialogCollapsed) return Promise.resolve();
    return runDialogGeometryTransition(() => {
      if (nextCollapsed) setHistoryOpen(false);
      setDialogCollapsed(nextCollapsed);
    }, skipFadeOut);
  }, [dialogCollapsed, runDialogGeometryTransition]);

  useEffect(() => () => {
    dialogMotionEpochRef.current += 1;
    dialogMotionCleanupRef.current();
  }, []);

  useEffect(() => {
    if (shellPresentation !== "agent") {
      setPassiveWindowResizeActive(false);
      return undefined;
    }

    let resizeEpoch = 0;
    let quietTimer = 0;
    let fallbackTimer = 0;
    const clearTimers = () => {
      window.clearTimeout(quietTimer);
      window.clearTimeout(fallbackTimer);
    };
    const finishResize = (epoch: number) => {
      if (epoch !== resizeEpoch) return;
      clearTimers();
      void waitForSideraPaintFrames(sideraPrefersReducedMotion() ? 1 : 2).then(() => {
        if (epoch === resizeEpoch) setPassiveWindowResizeActive(false);
      });
    };
    const handleResize = () => {
      resizeEpoch += 1;
      const epoch = resizeEpoch;
      setPassiveWindowResizeActive(true);
      clearTimers();
      quietTimer = window.setTimeout(
        () => finishResize(epoch),
        SIDERA_WINDOW_RESIZE_QUIET_MS,
      );
      fallbackTimer = window.setTimeout(
        () => finishResize(epoch),
        SIDERA_WINDOW_RESIZE_FALLBACK_MS,
      );
    };

    window.addEventListener("resize", handleResize);
    return () => {
      resizeEpoch += 1;
      clearTimers();
      window.removeEventListener("resize", handleResize);
    };
  }, [shellPresentation]);

  const measureFocusComposition = useCallback((
    preferredSide: "left" | "right" | undefined,
    fallbackSide: "left" | "right",
  ): SideraFocusComposition => {
    const page = pageRef.current;
    const dialog = dialogRef.current;
    const pageRect = page?.getBoundingClientRect();
    const dialogRect = dialog?.getBoundingClientRect();
    const viewportWidth = pageRect?.width ?? window.innerWidth;
    const viewportHeight = pageRect?.height ?? window.innerHeight;
    const titlebarHeight = page
      ? Number.parseFloat(
        window.getComputedStyle(page).getPropertyValue("--sidera-titlebar-height"),
      ) || 38
      : 38;
    const fallbackDialogWidth = Math.min(760, Math.max(560, viewportWidth * 0.42));
    const fallbackDialogHeight = Math.min(720, Math.max(182, viewportHeight * 0.58));
    const left = dialogRect
      ? dialogRect.left - (pageRect?.left ?? 0)
      : (viewportWidth - fallbackDialogWidth) * 0.5;
    const top = dialogRect
      ? dialogRect.top - (pageRect?.top ?? 0)
      : (viewportHeight - fallbackDialogHeight) * 0.5;
    const width = dialogRect?.width ?? fallbackDialogWidth;
    const height = dialogRect?.height ?? fallbackDialogHeight;
    return resolveSideraFocusComposition({
      viewportWidth,
      viewportHeight,
      titlebarHeight,
      dialogBounds: {
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
      },
      preferredSide,
      fallbackSide,
    });
  }, []);

  const resizeComposerTextarea = useCallback((textarea: HTMLTextAreaElement) => {
    textarea.style.height = `${SIDERA_COMPOSER_TEXTAREA_MIN_HEIGHT_PX}px`;
    const resolution = resolveSideraComposerHeight(textarea.value, textarea.scrollHeight);
    textarea.style.height = `${resolution.textareaHeightPx}px`;
    textarea.style.overflowY = resolution.overflowY;
  }, []);

  useLayoutEffect(() => {
    if (
      windowGeometryTransitionActive
      || passiveWindowResizeActive
      || dialogMotionPhase === "fading-out"
      || dialogMotionPhase === "geometry"
    ) return;
    const textarea = composerTextareaRef.current;
    if (textarea) resizeComposerTextarea(textarea);
  }, [
    dialogCollapsed,
    dialogMotionPhase,
    draft,
    exploreTheory,
    passiveWindowResizeActive,
    resizeComposerTextarea,
    theoryReturnActive,
    windowGeometryTransitionActive,
  ]);

  const rememberConversationScroll = useConversationViewportContinuity({
    historyRef, ownerKey: JSON.stringify([projectKey, activeConversationId]),
    layoutKey: JSON.stringify([toolWorkspaceOpen, toolWorkspaceExpanded, narrowTools, toolView,
      historyOpen, dialogCollapsed, dialogMotionPhase, exploreTheory, theoryReturnActive]),
    visible: !conversationLoading && !dialogCollapsed && !exploreTheory && !theoryReturnActive
      && dialogMotionPhase === "visible" && !windowGeometryTransitionActive && !passiveWindowResizeActive
      && !historyOpen && !(toolWorkspaceOpen && (toolWorkspaceExpanded || narrowTools && toolView === "tool")),
    turnCount: visibleConversationTurns.length, messages: visibleConversationTurns,
  });

  useEffect(() => {
    immersivePayloadRef.current = immersivePayload;
  }, [immersivePayload]);

  useEffect(() => {
    theoryPayloadRef.current = theoryPayload;
  }, [theoryPayload]);

  useEffect(() => {
    immersiveStyleRef.current = immersiveStyle;
  }, [immersiveStyle]);

  const saveElapsed = useCallback((style: AgentImmersiveStyle, value: number) => {
    const safeValue = Math.max(0, value);
    setImmersiveElapsedByStyle((current) => (
      Math.abs(current[style] - safeValue) <= 1e-6
        ? current
        : { ...current, [style]: safeValue }
    ));
    try {
      window.sessionStorage.setItem(elapsedStorageKeys[style], String(safeValue));
    } catch {
      // A blocked storage provider must not interrupt the starfield.
    }
  }, [elapsedStorageKeys]);

  const saveFlowCheckpoint = useCallback((style: AgentImmersiveStyle,
    checkpoint: AgentImmersiveFlowCheckpointV1,
  ) => {
    flowCheckpointRefs.current[style] = checkpoint;
    writeFlowCheckpoint(flowCheckpointStorageKeys[style], checkpoint);
  }, [flowCheckpointStorageKeys]);

  const lockAnalyticFallback = useCallback((reason: string) => {
    setForceAnalyticFallback(true);
    setImmersiveMetrics((current) => ({
      backend: "analytic-fallback",
      textureWidth: current?.textureWidth ?? 128,
      textureHeight: current?.textureHeight ?? 64,
      stepIndex: current?.stepIndex ?? 0,
      catchupSteps: current?.catchupSteps ?? 0,
      degradationReason: reason,
      boundaryTurnCount: current?.boundaryTurnCount ?? 0,
      visibleJumpCount: current?.visibleJumpCount ?? 0,
      checkpointRestoreErrorPx: current?.checkpointRestoreErrorPx ?? 0,
      contextLostCount: (current?.contextLostCount ?? 0) + 1,
    }));
    try {
      window.sessionStorage.setItem(flowFallbackStorageKey, "1");
    } catch {
      // The React state still prevents another GPGPU attempt in this session.
    }
  }, [flowFallbackStorageKey]);

  const ensurePayload = useCallback(async (mode: AgentBackgroundMode) => {
    const requestedIdentity = payloadProjectIdentityRef.current;
    const assertCurrentIdentity = () => {
      if (payloadProjectIdentityRef.current !== requestedIdentity) {
        throw new AgentBackgroundPayloadStaleError(
          `SIDERA_AGENT_BACKGROUND_PAYLOAD_STALE:${mode}`,
        );
      }
    };
    if (mode === "immersive") {
      const cached = immersivePayloadRef.current;
      if (
        immersivePayloadIdentityRef.current === requestedIdentity
        && cached?.sessionSeed === sessionSeed
      ) return cached;
      const payload = await waitForBackgroundPayload(
        mode,
        loadAgentImmersiveBackground({
          databaseDir: settings.databaseDir,
          projectId: activeProject.id,
          sessionSeed,
          paperCount: 6_000,
        }),
      );
      assertCurrentIdentity();
      immersivePayloadIdentityRef.current = requestedIdentity;
      immersivePayloadRef.current = payload;
      setImmersivePayload(payload);
      return payload;
    }
    const cached = theoryPayloadRef.current;
    if (
      theoryPayloadIdentityRef.current === requestedIdentity
      && cached?.ready
    ) return cached;
    const payload = await waitForBackgroundPayload(
      mode,
      getV20GalaxyPayload({
        databaseDir: settings.databaseDir,
        projectId: activeProject.id,
        mode: "galaxy",
      }),
    );
    assertCurrentIdentity();
    if (!payload.ready) {
      throw new TheoryBackgroundNotReadyError(
        payload.message || "理论星图快照尚未就绪。",
      );
    }
    theoryPayloadIdentityRef.current = requestedIdentity;
    theoryPayloadRef.current = payload;
    setTheoryPayload(payload);
    return payload;
  }, [activeProject.id, projectKey, sessionSeed, settings.databaseDir]);

  const resolveMessageReferences = useCallback(async (
    message: SideraAssistantMessage,
  ): Promise<SideraAnswerResolution> => {
    const references = normalizeSideraReferences(message.entityRefs).filter(
      (reference): reference is typeof reference & { kind: "paper" | "hotspot" } => (
        reference.kind === "paper" || reference.kind === "hotspot"
      ),
    );
    if (!isSideraMessageFocusReady(message) || references.length === 0) {
      const empty: SideraAnswerResolution = {
        status: "idle",
        entities: [],
        missing: [],
      };
      setAnswerResolutions((current) => ({ ...current, [message.id]: empty }));
      return empty;
    }
    const requestRevision = (
      answerResolutionRevisionRef.current.get(message.id) ?? 0
    ) + 1;
    answerResolutionRevisionRef.current.set(message.id, requestRevision);
    setAnswerResolutions((current) => ({
      ...current,
      [message.id]: {
        status: "resolving",
        entities: current[message.id]?.entities ?? [],
        missing: current[message.id]?.missing ?? [],
      },
    }));
    try {
      const identityPayload = await ensurePayload(
        "immersive",
      ) as AgentImmersiveBackgroundPayloadV2;
      const scene = await resolveAgentDualFocusScene({
        databaseDir: settings.databaseDir,
        projectId: activeProject.id,
        sourceSnapshotId: identityPayload.sourceSnapshotId,
        sampledPaperIds: identityPayload.papers.map((paper) => paper.id),
        primary: {
          kind: references[0].kind,
          entityId: references[0].entityId,
        },
        evidenceEntityIds: references
          .slice(1, 6)
          .map((reference) => reference.entityId),
        contextEntityIds: references
          .slice(6)
          .map((reference) => reference.entityId),
        relation: "answer-evidence",
      });
      if (
        answerResolutionRevisionRef.current.get(message.id) !== requestRevision
      ) {
        return {
          status: "failed",
          entities: [],
          missing: [],
          error: "SIDERA_STALE_RESOLUTION",
        };
      }
      const resolvedEntities = [
        scene.primary,
        ...scene.evidence,
        ...scene.context,
      ];
      const resolvedById = new Map(
        resolvedEntities.map((entity) => [entity.entityId, entity]),
      );
      const resolved = references.map((reference) => ({
        reference,
        entity: resolvedById.get(reference.entityId) ?? {
          kind: reference.kind,
          entityId: reference.entityId,
          membership: "missing" as const,
        },
      }));
      const result: SideraAnswerResolution = {
        status: "ready",
        entities: resolved.filter(({ entity }) => entity.membership !== "missing"),
        missing: resolved
          .filter(({ entity }) => entity.membership === "missing")
          .map(({ reference }) => reference),
      };
      setAnswerResolutions((current) => ({
        ...current,
        [message.id]: result,
      }));
      return result;
    } catch (error) {
      if (error instanceof AgentBackgroundPayloadStaleError) {
        return {
          status: "failed",
          entities: [],
          missing: [],
          error: error.message,
        };
      }
      const result: SideraAnswerResolution = {
        status: "failed",
        entities: [],
        missing: [],
        error: error instanceof Error ? error.message : String(error),
      };
      if (
        answerResolutionRevisionRef.current.get(message.id) === requestRevision
      ) {
        setAnswerResolutions((current) => ({
          ...current,
          [message.id]: result,
        }));
      }
      return result;
    }
  }, [
    activeProject.id,
    ensurePayload,
    settings.databaseDir,
  ]);

  const presentSideraSession = useCallback((
    nextSession: SideraFocusSession,
    phase: "acquiring" | "retargeting",
  ) => {
    const current = nextSession.candidates[nextSession.currentIndex];
    if (!current) return;
    const revision = focusRevisionRef.current + 1;
    focusRevisionRef.current = revision;
    window.clearTimeout(focusReleaseTimerRef.current);
    const intent: AgentDualFocusIntent = normalizeAgentDualFocusIntent({
      revision,
      primary: {
        kind: current.entity.kind,
        entityId: current.entity.entityId,
        mode: "full-focus",
        reason: "citation-click",
      },
      evidenceEntityIds: [],
      contextEntityIds: [],
    });
    const scene = {
      primary: current.entity,
      evidence: [],
      context: [],
      relation: "answer-evidence" as AgentDualFocusRelation,
      sourceSnapshotId: current.entity.sourceSnapshotId
        ?? immersivePayloadRef.current?.sourceSnapshotId
        ?? "",
    };
    const validationError = validateAgentDualFocusScene(scene);
    if (validationError) {
      setFocusRuntime({
        ...createIdleAgentDualFocusRuntime(preferredMode),
        primaryId: current.entity.entityId,
        membership: current.entity.membership,
        resolutionError: validationError,
      });
      return;
    }
    const resolvedSession = {
      ...nextSession,
      backgroundMode: preferredMode,
      phase,
    };
    setFocusSession(resolvedSession);
    setFocusPresentation({
      intent,
      scene,
      releasing: false,
      productMode: "sidera-explicit",
      side: nextSession.side,
      composition: nextSession.composition,
      sideraPhase: phase,
    });
    setFocusRuntime({
      phase,
      backgroundMode: preferredMode,
      primaryId: current.entity.entityId,
      membership: current.entity.membership,
      progress: 0,
      contextSide: nextSession.side,
      targetBlend: phase === "retargeting" ? 1 : 0,
      cameraBlend: 0,
      backgroundDimBlend: phase === "retargeting" ? 1 : 0,
      infoBlend: 0,
    });
  }, [preferredMode]);

  const activateMessageFocus = useCallback(async (
    message: SideraAssistantMessage,
    selectedEntityId?: string,
  ) => {
    if (!isSideraMessageFocusReady(message)) return;
    setHistoryOpen(false);
    let resolution = answerResolutions[message.id];
    if (!resolution || resolution.status !== "ready") {
      setFocusRuntime({
        phase: "resolving",
        backgroundMode: preferredMode,
        primaryId: selectedEntityId,
        progress: 0,
      });
      resolution = await resolveMessageReferences(message);
    }
    if (resolution.status !== "ready" || resolution.entities.length === 0) {
      setFocusRuntime({
        ...createIdleAgentDualFocusRuntime(preferredMode),
        primaryId: selectedEntityId,
        resolutionError: resolution.error
          ?? "本回答没有可在当前文献库中聚焦的实体。",
      });
      return;
    }
    const candidates = buildSideraCarouselWindow(
      resolution.entities,
      selectedEntityId,
    );
    const selected = selectedEntityId
      ?? candidates[0]?.entity.entityId
      ?? "";
    const existingSide = focusSession?.messageId === message.id
      ? focusSession.side
      : undefined;
    const fallbackSide = chooseSideraFallbackSide(message.id, selected);
    const composition = measureFocusComposition(existingSide, fallbackSide);
    const side = composition.side;
    presentSideraSession({
      messageId: message.id,
      candidates,
      currentIndex: resolveSideraInitialIndex(candidates, selected),
      side,
      composition,
      backgroundMode: preferredMode,
      phase: focusSession ? "retargeting" : "acquiring",
    }, focusSession ? "retargeting" : "acquiring");
    setAllObjectsMessageId("");
  }, [
    answerResolutions,
    focusSession,
    measureFocusComposition,
    preferredMode,
    presentSideraSession,
    resolveMessageReferences,
  ]);

  useEffect(() => {
    const messageId = focusSession?.messageId;
    const side = focusSession?.side;
    if (!messageId || !side) return;
    const fallbackSide = chooseSideraFallbackSide(
      messageId,
      focusSession.candidates[focusSession.currentIndex]?.entity.entityId ?? messageId,
    );
    const updateComposition = () => {
      const composition = measureFocusComposition(side, fallbackSide);
      setFocusSession((current) => {
        if (!current || current.messageId !== messageId) return current;
        const previous = current.composition;
        if (
          Math.abs(previous.targetCenterPx[0] - composition.targetCenterPx[0]) < 0.25
          && Math.abs(previous.targetCenterPx[1] - composition.targetCenterPx[1]) < 0.25
          && Math.abs(previous.targetDiameterPx - composition.targetDiameterPx) < 0.25
          && Math.abs(previous.dialogGapPx - composition.dialogGapPx) < 0.25
        ) {
          return current;
        }
        return { ...current, composition };
      });
      setFocusPresentation((current) => (
        current ? { ...current, side: composition.side, composition } : current
      ));
    };
    updateComposition();
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(updateComposition);
    if (pageRef.current) observer?.observe(pageRef.current);
    if (dialogRef.current) observer?.observe(dialogRef.current);
    if (evidenceCardRef.current) observer?.observe(evidenceCardRef.current);
    window.addEventListener("resize", updateComposition);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateComposition);
    };
  }, [
    focusSession?.currentIndex,
    focusSession?.messageId,
    focusSession?.side,
    measureFocusComposition,
  ]);

  const retargetFocus = useCallback((nextIndex: number) => {
    if (!focusSession) return;
    const bounded = Math.max(
      0,
      Math.min(focusSession.candidates.length - 1, nextIndex),
    );
    if (bounded === focusSession.currentIndex) return;
    presentSideraSession({
      ...focusSession,
      currentIndex: bounded,
      phase: "retargeting",
    }, "retargeting");
  }, [focusSession, presentSideraSession]);

  const releaseFocus = useCallback(() => {
    window.clearTimeout(focusReleaseTimerRef.current);
    focusRevisionRef.current += 1;
    setFocusSession((current) => (
      current ? { ...current, phase: "releasing" } : current
    ));
    setFocusPresentation((current) => (
      current ? { ...current, releasing: true } : current
    ));
    setFocusRuntime((current) => ({
      ...current,
      phase: current.primaryId ? "releasing" : "idle",
      progress: 0,
      resolutionError: undefined,
    }));
    focusReleaseTimerRef.current = window.setTimeout(() => {
      setFocusPresentation(null);
      setFocusSession(null);
      setFocusRuntime({
        ...createIdleAgentDualFocusRuntime(preferredMode),
        resolutionError: "SIDERA_FOCUS_RELEASE_TIMEOUT",
      });
    }, 10_000);
  }, [preferredMode]);

  const requestHistoryOpen = useCallback((nextHistoryOpen: boolean) => {
    if (nextHistoryOpen === historyOpen) return Promise.resolve();
    const origin = { ...historyInteractionRef.current };
    return runDialogGeometryTransition(() => {
      if (nextHistoryOpen && focusPresentation) releaseFocus();
      setHistoryOpen(nextHistoryOpen);
    }).then(() => {
      const current = historyInteractionRef.current;
      if (current.ownerKey !== origin.ownerKey || current.revision !== origin.revision
        || current.open !== nextHistoryOpen) return;
      if (nextHistoryOpen) historyCloseButtonRef.current?.focus();
      else composerTextareaRef.current?.focus();
    });
  }, [focusPresentation, historyOpen, releaseFocus, runDialogGeometryTransition]);

  const handleFocusRuntime = useCallback((
    snapshot: AgentDualFocusRuntimeSnapshot,
  ) => {
    if (snapshot.backgroundMode !== preferredMode) return;
    setFocusRuntime((current) => {
      if (
        current.primaryId
        && snapshot.primaryId
        && current.primaryId !== snapshot.primaryId
      ) return current;
      return {
        ...snapshot,
        backgroundMode: preferredMode,
      };
    });
    setFocusSession((current) => {
      if (
        !current
        || (
          snapshot.primaryId
          && current.candidates[current.currentIndex]?.entity.entityId
            !== snapshot.primaryId
        )
      ) return current;
      const phase = snapshot.phase === "hold"
        ? "hold"
        : snapshot.phase === "releasing"
          ? "releasing"
          : snapshot.phase === "retargeting"
            ? "retargeting"
            : snapshot.phase === "acquiring"
              ? "acquiring"
              : current.phase;
      return current.phase === phase ? current : { ...current, phase };
    });
    if (
      snapshot.phase === "idle"
      && focusPresentation
      && (
        !snapshot.primaryId
        || snapshot.primaryId === focusPresentation.scene.primary.entityId
      )
    ) {
      window.clearTimeout(focusReleaseTimerRef.current);
      setFocusPresentation(null);
      setFocusSession(null);
    }
  }, [focusPresentation, preferredMode]);

  useEffect(() => {
    visibleAssistantMessages.forEach((message) => {
      if (
        !isSideraMessageFocusReady(message)
        || answerResolutions[message.id]
      ) return;
      void resolveMessageReferences(message);
    });
  }, [
    answerResolutions,
    resolveMessageReferences,
    visibleAssistantMessages,
  ]);

  const activeResolvedReference = focusSession
    ?.candidates[focusSession.currentIndex];

  useEffect(() => {
    const entity = activeResolvedReference?.entity;
    if (!entity || entity.kind !== "paper") {
      setFocusPaperDetail(null);
      setFocusPaperDetailStatus("idle");
      return undefined;
    }
    let disposed = false;
    setFocusPaperDetail(null);
    setFocusPaperDetailStatus("loading");
    void getPapersByIds(
      settings.databaseDir,
      activeProject.id,
      [entity.entityId],
    ).then((papers) => {
      if (disposed) return;
      const paper = papers[0] ?? null;
      setFocusPaperDetail(paper);
      setFocusPaperDetailStatus(paper ? "ready" : "missing");
    }).catch(() => {
      if (disposed) return;
      setFocusPaperDetailStatus("error");
    });
    return () => {
      disposed = true;
    };
  }, [
    activeProject.id,
    activeResolvedReference?.entity.entityId,
    activeResolvedReference?.entity.kind,
    settings.databaseDir,
  ]);

  useEffect(() => {
    if (!focusSession || !activeResolvedReference) {
      if (!restoredSideraSessionRef.current && storedSideraSession) return;
      writeStoredSideraSession(sideraSessionStorageKey, null);
      return;
    }
    writeStoredSideraSession(sideraSessionStorageKey, {
      messageId: focusSession.messageId,
      entityId: activeResolvedReference.entity.entityId,
      side: focusSession.side,
      backgroundMode: preferredMode,
      dialogCollapsed,
      devMessages: developmentFixturesEnabled ? devAssistantMessages : [],
    });
  }, [
    activeResolvedReference,
    developmentFixturesEnabled,
    devAssistantMessages,
    dialogCollapsed,
    focusSession,
    preferredMode,
    sideraSessionStorageKey,
    storedSideraSession,
  ]);

  useEffect(() => {
    if (
      restoredSideraSessionRef.current
      || !storedSideraSession
      || focusPresentation
    ) return;
    const message = visibleAssistantMessages.find(
      (candidate) => candidate.id === storedSideraSession.messageId,
    );
    if (!message) {
      restoredSideraSessionRef.current = true;
      writeStoredSideraSession(sideraSessionStorageKey, null);
      return;
    }
    const resolution = answerResolutions[message.id];
    if (!resolution || resolution.status === "resolving") return;
    restoredSideraSessionRef.current = true;
    setDialogCollapsed(storedSideraSession.dialogCollapsed);
    void activateMessageFocus(message, storedSideraSession.entityId);
  }, [
    activateMessageFocus,
    answerResolutions,
    focusPresentation,
    sideraSessionStorageKey,
    storedSideraSession,
    visibleAssistantMessages,
  ]);

  const reportInitialReady = useCallback(() => {
    if (initialReadyReportedRef.current) return;
    initialReadyReportedRef.current = true;
    onInitialReady?.();
  }, [onInitialReady]);

  const revealRenderer = useCallback(() => {
    window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => {
      setMaskVisible(false);
      reportInitialReady();
      window.setTimeout(() => setSwitching(false), 220);
    }, 24);
  }, [reportInitialReady]);

  const mountBackground = useCallback(async (
    mode: AgentBackgroundMode,
    useCoverDelay: boolean,
    requestedImmersiveStyle: AgentImmersiveStyle = immersiveStyleRef.current,
    allowColdStartTheoryFallback = false,
  ) => {
    const token = ++switchTokenRef.current;
    setBackgroundFailure(null);
    if (!allowColdStartTheoryFallback) setDynamicFallbackNotice("");
    setSwitching(true);
    setMaskVisible(true);
    if (useCoverDelay) await delay(180);
    if (token !== switchTokenRef.current) return;
    setMountedMode(null);
    setMountedImmersiveStyle(null);
    // Yield one macrotask so React can dispose the previous renderer before a
    // replacement is mounted. A RAF is deliberately not used here: WebView2
    // may throttle RAF while a native window is being revealed, which used to
    // leave the real startup path suspended before payload loading even began.
    await delay(0);
    if (token !== switchTokenRef.current) return;
    try {
      await ensurePayload(mode);
      if (token !== switchTokenRef.current) return;
      if (mode === "immersive") {
        // Freeze the resume state for this renderer instance. The renderer
        // writes a newer checkpoint during cleanup; feeding that mutable ref
        // back as a live prop would retrigger the effect cleanup recursively.
        mountedFlowCheckpointRef.current = flowCheckpointRefs.current[
          requestedImmersiveStyle
        ];
      }
      setMountedImmersiveStyle(
        mode === "immersive" ? requestedImmersiveStyle : null,
      );
      setMountedMode(mode);
    } catch (error) {
      if (token !== switchTokenRef.current) return;
      if (error instanceof AgentBackgroundPayloadStaleError) return;
      if (
        mode === "theory"
        && allowColdStartTheoryFallback
        && !initialReadyReportedRef.current
        && error instanceof TheoryBackgroundNotReadyError
      ) {
        try {
          await ensurePayload("immersive");
          if (token !== switchTokenRef.current) return;
          mountedFlowCheckpointRef.current = flowCheckpointRefs.current[
            requestedImmersiveStyle
          ];
          setPreferredMode("immersive");
          setDynamicFallbackNotice(
            `理论星图尚未就绪，已降级到真实沉浸动态背景。${error.message}`,
          );
          setMountedImmersiveStyle(requestedImmersiveStyle);
          setMountedMode("immersive");
          return;
        } catch (fallbackError) {
          if (token !== switchTokenRef.current) return;
          if (fallbackError instanceof AgentBackgroundPayloadStaleError) return;
          const fallbackMessage = fallbackError instanceof Error
            ? fallbackError.message
            : "沉浸背景载荷读取失败。";
          const message = "SIDERA_AGENT_DYNAMIC_FALLBACK_FAILED:"
            + `theory=${error.message};immersive=${fallbackMessage}`;
          setBackgroundFailure({ mode: "immersive", stage: "payload", message });
          setSwitching(false);
          setMaskVisible(false);
          onInitialError?.(message);
          return;
        }
      }
      const message = error instanceof Error ? error.message : "背景载荷读取失败。";
      setBackgroundFailure({ mode, stage: "payload", message });
      setSwitching(false);
      setMaskVisible(false);
      onInitialError?.(message);
    }
  }, [ensurePayload, onInitialError]);

  useEffect(() => {
    if (forceStaticBackground) {
      switchTokenRef.current += 1;
      setMountedMode(null);
      setBackgroundFailure(null);
      setSwitching(false);
      setMaskVisible(false);
      const readyTimer = window.setTimeout(reportInitialReady, 24);
      return () => window.clearTimeout(readyTimer);
    }
    immersivePayloadRef.current = null;
    theoryPayloadRef.current = null;
    immersivePayloadIdentityRef.current = null;
    theoryPayloadIdentityRef.current = null;
    setImmersivePayload(null);
    setTheoryPayload(null);
    setTheoryAvailability({ state: "idle", message: "" });
    setDynamicFallbackNotice("");
    setImmersiveElapsedByStyle({
      "random-field": readElapsedSeconds(elapsedStorageKeys["random-field"]),
      "star-river": readElapsedSeconds(elapsedStorageKeys["star-river"]),
    });
    flowCheckpointRefs.current = {
      "random-field": readFlowCheckpoint(
        flowCheckpointStorageKeys["random-field"],
        sessionSeed,
      ),
      "star-river": readFlowCheckpoint(
        flowCheckpointStorageKeys["star-river"],
        sessionSeed,
      ),
    };
    mountedFlowCheckpointRef.current = flowCheckpointRefs.current[
      immersiveStyleRef.current
    ];
    const forcedByReview = import.meta.env.DEV
      && new URLSearchParams(window.location.search).get("flowBackend") === "analytic";
    let sessionFallback = false;
    try {
      sessionFallback = window.sessionStorage.getItem(flowFallbackStorageKey) === "1";
    } catch {
      sessionFallback = false;
    }
    setForceAnalyticFallback(forcedByReview || sessionFallback);
    setImmersiveMetrics(null);
    theoryPoseRef.current = readTheoryCameraPose(theoryPoseStorageKey);
    setExploreTheory(false);
    setTheoryReturnActive(false);
    setTheoryReturnPhase("idle");
    setTheoryNavigation({
      level: "overview",
      explorationState: "overview",
      paperFocusState: "idle",
      transitioning: false,
    });
    if (backgroundPresentation !== "suspended") {
      void mountBackground(
        shellPresentation === "workbench" ? "immersive" : preferredMode,
        false,
        shellPresentation === "workbench" ? "star-river" : immersiveStyleRef.current,
        shellPresentation === "agent" && preferredMode === "theory",
      );
    }
    return () => {
      switchTokenRef.current += 1;
      window.clearTimeout(revealTimerRef.current);
      window.clearTimeout(focusReleaseTimerRef.current);
    };
    // `preferredMode` intentionally stays outside the dependency list: mode
    // changes are sequenced by `switchBackground` so two renderers never overlap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    elapsedStorageKeys,
    flowCheckpointStorageKeys,
    flowFallbackStorageKey,
    mountBackground,
    forceStaticBackground,
    projectKey,
    reportInitialReady,
    sessionSeed,
    theoryPoseStorageKey,
  ]);

  const previousShellPresentationRef = useRef({
    presentation: backgroundPresentation,
    toolsSuspended: backgroundSuspended,
  });
  useEffect(() => {
    const previous = previousShellPresentationRef.current;
    if (
      previous.presentation === backgroundPresentation
      && previous.toolsSuspended === backgroundSuspended
    ) return;
    // A native institution page and an Agent tool both suspend the background,
    // but only the former owns the black cover. Track the owner as well as the
    // effective presentation so suspended -> suspended can hand it off.
    previousShellPresentationRef.current = {
      presentation: backgroundPresentation,
      toolsSuspended: backgroundSuspended,
    };
    if (forceStaticBackground) return;
    setMoreOpen(false);
    if (backgroundPresentation === "suspended") {
      switchTokenRef.current += 1;
      window.clearTimeout(revealTimerRef.current);
      setSwitching(false);
      setMaskVisible(!backgroundSuspended);
      setMountedMode(null);
      setMountedImmersiveStyle(null);
      return;
    }
    const targetMode = shellPresentation === "workbench" ? "immersive" : preferredMode;
    const targetStyle = shellPresentation === "workbench"
      ? "star-river"
      : immersiveStyleRef.current;
    if (
      mountedMode === targetMode
      && (
        targetMode !== "immersive"
        || mountedImmersiveStyle === targetStyle
      )
    ) {
      setMaskVisible(false);
      setSwitching(false);
      return;
    }
    void mountBackground(
      targetMode,
      true,
      targetStyle,
    );
  }, [
    forceStaticBackground,
    mountBackground,
    mountedImmersiveStyle,
    mountedMode,
    preferredMode,
    shellPresentation,
    backgroundPresentation,
    backgroundSuspended,
  ]);

  const applyTheoryDialogExploreAmount = useCallback((amount: number) => {
    const page = pageRef.current;
    if (!page) return;
    // Camera return must not temporarily expand a dialog the user kept collapsed.
    const bounded = dialogCollapsed ? 1 : Math.max(0, Math.min(1, amount));
    page.style.setProperty(
      "--agent-return-dialog-top",
      `calc(${50 + bounded * 50}% - ${bounded * 21}px)`,
    );
    page.style.setProperty(
      "--agent-return-dialog-translate-y",
      `${-50 - bounded * 50}%`,
    );
    page.style.setProperty(
      "--agent-return-dialog-width",
      `${500 - bounded * 60}px`,
    );
    page.style.setProperty(
      "--agent-return-dialog-min-height",
      `${182 * (1 - bounded)}px`,
    );
    page.style.setProperty(
      "--agent-return-dialog-padding",
      `${18 * (1 - bounded)}px`,
    );
    page.style.setProperty(
      "--agent-return-dialog-radius",
      `${26 - bounded * 11}px`,
    );
    page.dataset.theoryReturnDialogExploreAmount = bounded.toFixed(6);
  }, [dialogCollapsed]);

  useEffect(() => {
    if (!pendingExploreAfterFocus || focusPresentation) return;
    setPendingExploreAfterFocus(false);
    applyTheoryDialogExploreAmount(1);
    setExploreTheory(true);
  }, [
    applyTheoryDialogExploreAmount,
    focusPresentation,
    pendingExploreAfterFocus,
  ]);

  const beginTheoryExploreExit = useCallback(() => {
    if (!exploreTheory || theoryReturnActive) return;
    applyTheoryDialogExploreAmount(1);
    setTheoryReturnPhase("return-preparing");
    setTheoryReturnActive(true);
    setExploreTheory(false);
  }, [
    applyTheoryDialogExploreAmount,
    exploreTheory,
    theoryReturnActive,
  ]);

  const requestTheoryNavigation = useCallback((
    kind: AgentTheoryNavigationRequest["kind"],
  ) => {
    setTheoryNavigationRequest((current) => ({
      kind,
      nonce: current.nonce + 1,
    }));
  }, []);

  const handleTheoryReturnProgress = useCallback((
    snapshot: AgentTheoryReturnProgressSnapshot,
  ) => {
    if (snapshot.phase === "idle") {
      applyTheoryDialogExploreAmount(0);
      const page = pageRef.current;
      if (page) {
        page.dataset.theoryReturnCameraProgress = "0.000000";
        page.dataset.theoryReturnProgressError = "0.000000";
      }
      setTheoryReturnPhase("idle");
      setTheoryReturnActive(false);
      return;
    }
    setTheoryReturnPhase(snapshot.phase);
    setTheoryReturnActive(true);
    const cameraProgress = snapshot.phase === "return-preparing"
      ? 0
      : snapshot.progress;
    applyTheoryDialogExploreAmount(1 - cameraProgress);
    const page = pageRef.current;
    if (page) {
      const dialogProgress = 1 - Number(
        page.dataset.theoryReturnDialogExploreAmount ?? 1,
      );
      page.dataset.theoryReturnCameraProgress =
        cameraProgress.toFixed(6);
      page.dataset.theoryReturnProgressError = Math.abs(
        (dialogCollapsed ? 0 : cameraProgress) - dialogProgress,
      ).toFixed(6);
    }
  }, [applyTheoryDialogExploreAmount, dialogCollapsed]);

  const dismissTheoryAvailability = useCallback(() => {
    setTheoryAvailability({ state: "idle", message: "" });
    window.requestAnimationFrame(() => {
      theoryAvailabilityTriggerRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!theoryAvailabilityVisible) return undefined;
    const frame = window.requestAnimationFrame(() => {
      theoryAvailabilityContinueRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [theoryAvailabilityVisible]);

  useEffect(() => {
    if (
      !theoryAvailabilityVisible
      && !exploreTheory
      && !focusPresentation
      && !navigationOpen
    ) return undefined;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (theoryAvailabilityVisible) {
        dismissTheoryAvailability();
      } else if (navigationOpen) {
        onCloseNavigation?.();
      } else if (focusPresentation) {
        releaseFocus();
      } else if (theoryNavigation.level === "paper") {
        requestTheoryNavigation("return-system");
      } else if (theoryNavigation.level === "system") {
        requestTheoryNavigation("return-overview");
      } else {
        beginTheoryExploreExit();
      }
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [
    beginTheoryExploreExit,
    dismissTheoryAvailability,
    exploreTheory,
    focusPresentation,
    navigationOpen,
    onCloseNavigation,
    releaseFocus,
    requestTheoryNavigation,
    theoryAvailabilityVisible,
    theoryNavigation.level,
  ]);

  const switchBackground = async (
    mode: AgentBackgroundMode,
    trigger?: HTMLElement | null,
  ) => {
    if (mode === preferredMode || switching) return;
    setMoreOpen(false);
    if (mode === "theory") {
      theoryAvailabilityTriggerRef.current = trigger
        ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }
    if (mode === "theory" && !forceStaticBackground) {
      const preflightToken = ++switchTokenRef.current;
      setTheoryAvailability({ state: "checking", message: "" });
      setSwitching(true);
      try {
        await ensurePayload("theory");
      } catch (error) {
        if (preflightToken !== switchTokenRef.current) return;
        if (error instanceof AgentBackgroundPayloadStaleError) return;
        const message = error instanceof Error
          ? error.message
          : "理论星图载荷读取失败。";
        setTheoryAvailability({
          state: error instanceof TheoryBackgroundNotReadyError
            ? "not-ready"
            : "failed",
          message,
        });
        setSwitching(false);
        return;
      }
      if (preflightToken !== switchTokenRef.current) return;
    }
    setTheoryAvailability({ state: "idle", message: "" });
    setExploreTheory(false);
    setTheoryReturnActive(false);
    setTheoryReturnPhase("idle");
    setTheoryNavigation({
      level: "overview",
      explorationState: "overview",
      paperFocusState: "idle",
      transitioning: false,
    });
    setPreferredMode(mode);
    setFocusSession((current) => (
      current ? { ...current, backgroundMode: mode, phase: "acquiring" } : current
    ));
    setFocusRuntime((current) => (
      current.primaryId
        ? {
          ...current,
          phase: "acquiring",
          backgroundMode: mode,
          progress: 0,
        }
        : createIdleAgentDualFocusRuntime(mode)
    ));
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // The mode remains valid for the current session.
    }
    if (forceStaticBackground) {
      setSwitching(false);
      return;
    }
    await mountBackground(mode, true);
  };

  const switchImmersiveStyle = async (style: AgentImmersiveStyle) => {
    if (style === immersiveStyleRef.current || switching) return;
    immersiveStyleRef.current = style;
    setMoreOpen(false);
    setImmersiveStyle(style);
    setFocusSession((current) => (
      current ? { ...current, phase: "acquiring" } : current
    ));
    setFocusRuntime((current) => (
      current.primaryId
        ? { ...current, phase: "acquiring", progress: 0 }
        : current
    ));
    try {
      window.localStorage.setItem(IMMERSIVE_STYLE_STORAGE_KEY, style);
    } catch {
      // The in-memory selection remains valid for this session.
    }
    if (forceStaticBackground || preferredMode !== "immersive") return;
    await mountBackground("immersive", true, style);
  };

  const submitPrompt = () => {
    const text = draft.trim();
    if (!text || conversationGenerating || conversationLoading || researchScopeRestoreIssue) return;
    void requestDialogCollapsed(false, true);
    if (focusPresentation) releaseFocus();
    const event: AgentPromptSubmitEvent = {
      text,
      backgroundMode: preferredMode,
      submittedAtMs: Date.now(),
      ...agentResearchPromptContext(researchContext),
      researchScopeLabel: researchContext?.label,
      researchWorkspaceKey: researchContext?.workspaceKey,
    };
    setDraft("");
    onPromptSubmit?.(event);
    if (preferredMode === "theory" && exploreTheory) {
      beginTheoryExploreExit();
    }
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    submitPrompt();
  };

  useEffect(() => {
    if (!toolWorkspaceOpen) return;
    setToolView("tool"); setHistoryOpen(false); setExploreTheory(false);
    if (focusPresentation) releaseFocus();
    void requestDialogCollapsed(false, true);
  }, [toolWorkspaceOpen, toolIntentNonce]);
  useEffect(() => {
    if (historyOpen && toolWorkspaceOpen && (toolWorkspaceExpanded || narrowTools && toolView === "tool")) {
      setHistoryOpen(false);
    }
  }, [historyOpen, toolWorkspaceOpen, toolWorkspaceExpanded, narrowTools, toolView]);
  const showToolConversation = () => {
    setToolView("conversation"); setHistoryOpen(false); onExitToolExpanded?.();
    void requestDialogCollapsed(false, true).then(() => composerTextareaRef.current?.focus());
  };
  useEffect(() => {
    if (researchContext) showToolConversation();
  }, [researchContext]);
  const requestInstitutionSource = () => {
    setPendingReadingDraft(null);
    setPendingInstitutionSource(false);
    if (onlineSourceNeedsDraftConfirmation(draft, researchContext?.kind)) setPendingInstitutionSource(true);
    else { onChooseInstitutionSource?.(); composerTextareaRef.current?.focus(); }
  };
  useEffect(() => {
    if (institutionSourceRequestNonce <= consumedInstitutionRequest.current) return;
    consumedInstitutionRequest.current = institutionSourceRequestNonce;
    requestInstitutionSource();
  }, [institutionSourceRequestNonce]);
  useEffect(() => { setPendingInstitutionSource(false); }, [activeConversationId, projectKey]);
  const useReadingDraft = (intent: AgentReadingDraftIntent) => {
    if (!readingDraftOrigin) return;
    const update = acceptAgentReadingDraft(intent, readingDraftOrigin);
    // Parent checks live workspace/conversation refs; React batches scope and draft atomically.
    if (!update || !onAcceptReadingDraft?.(intent)) return;
    setDraft(update.draft); setPendingReadingDraft(null); setPendingInstitutionSource(false); showToolConversation();
  };
  useEffect(() => {
    if (!readingDraftIntent || !readingDraftOrigin) return;
    const decision = receiveAgentReadingDraft(draft, readingDraftIntent, readingDraftOrigin, consumedReadingNonceRef.current);
    if (decision === "ignore") { onReadingDraftIntentHandled?.(readingDraftIntent.nonce); return; }
    consumedReadingNonceRef.current = readingDraftIntent.nonce;
    setPendingInstitutionSource(false);
    if (decision === "confirm") {
      setPendingReadingDraft(structuredClone(readingDraftIntent)); showToolConversation();
    } else useReadingDraft(readingDraftIntent);
    onReadingDraftIntentHandled?.(readingDraftIntent.nonce);
  }, [readingDraftIntent, readingDraftOrigin, draft]);
  useEffect(() => {
    if (pendingReadingDraft && (!readingDraftOrigin || !isAgentReadingDraftCurrent(pendingReadingDraft, readingDraftOrigin))) {
      setPendingReadingDraft(null);
    }
  }, [readingDraftOrigin, pendingReadingDraft]);
  useEffect(() => {
    if (toolApproval) showToolConversation();
  }, [toolApproval]);
  useEffect(() => {
    if (!toolWorkspaceOpen && !historyOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      if (historyOpen) { void requestHistoryOpen(false); return; }
      if (toolWorkspaceExpanded) onExitToolExpanded?.();
      else { onCloseTools?.(); composerTextareaRef.current?.focus(); }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [toolWorkspaceOpen, toolWorkspaceExpanded, historyOpen, requestHistoryOpen, onCloseTools, onExitToolExpanded]);

  const activeHotspotDetail = useMemo<Hotspot | null>(() => {
    const entity = activeResolvedReference?.entity;
    if (!entity) return null;
    const hotspotId = entity.kind === "hotspot"
      ? entity.entityId
      : entity.hotspotId;
    if (!hotspotId) return null;
    return hotspots.find((hotspot) => hotspot.id === hotspotId)
      ?? theoryPayload?.hotspotRecords?.find((hotspot) => (
      hotspot.id === hotspotId
    )) ?? null;
  }, [activeResolvedReference, hotspots, theoryPayload]);

  const focusedMessage = focusSession
    ? visibleAssistantMessages.find((message) => (
      message.id === focusSession.messageId
    ))
    : undefined;
  const allObjectsResolution = allObjectsMessageId
    ? answerResolutions[allObjectsMessageId]
    : undefined;

  const appendDevAnswerFixture = useCallback((
    status: SideraAssistantMessage["status"],
    overflow = false,
  ) => {
    const evidenceIds = parseFocusEntityIds(focusEvidenceInput);
    const fallbackPaperIds = immersivePayload?.papers
      .slice(0, overflow ? 10 : 5)
      .map((paper) => paper.id) ?? [];
    const hotspotIds = new Set(
      immersivePayload?.hotspots.map((hotspot) => hotspot.id) ?? [],
    );
    const requested = [
      focusEntityId.trim(),
      ...evidenceIds,
      ...(overflow ? fallbackPaperIds : []),
    ].filter(Boolean);
    const seen = new Set<string>();
    const entityRefs = requested
      .filter((entityId) => {
        if (seen.has(entityId)) return false;
        seen.add(entityId);
        return true;
      })
      .map<SideraAnswerEntityReference>((entityId, index) => ({
        kind: index === 0
          ? focusEntityKind
          : hotspotIds.has(entityId)
            ? "hotspot"
            : "paper",
        entityId,
        citationIndex: index + 1,
        mentionOrder: index,
        role: index === 0 ? "discussed" : "cited",
        relationSummary: index === 0
          ? "这是本回答重点讨论的研究对象。"
          : "该对象为本回答中的直接证据。",
      }));
    if (!entityRefs.length) return;
    const sequence = devMessageSequenceRef.current + 1;
    devMessageSequenceRef.current = sequence;
    const message: SideraAssistantMessage = {
      id: `sidera-dev-${Date.now()}-${sequence}`,
      status,
      markdown: status === "streaming"
        ? "正在依据本地文献证据组织回答。流式阶段不会操控背景……"
        : "基于当前本地文献库，以下对象构成本回答的核心证据。回答完成后，用户可以主动打开证据舞台逐项查看。",
      entityRefs,
    };
    setDevAssistantMessages((current) => [...current, message].slice(-8));
  }, [
    focusEntityId,
    focusEntityKind,
    focusEvidenceInput,
    immersivePayload,
  ]);

  const requestTheoryExplore = useCallback(() => {
    setHistoryOpen(false);
    if (focusPresentation) {
      setPendingExploreAfterFocus(true);
      releaseFocus();
      return;
    }
    applyTheoryDialogExploreAmount(1);
    setExploreTheory(true);
  }, [
    applyTheoryDialogExploreAmount,
    focusPresentation,
    releaseFocus,
  ]);

  const openFocusedDetail = useCallback(() => {
    const entity = activeResolvedReference?.entity;
    if (!entity) return;
    if (entity.kind === "paper") {
      onOpenPaperDetail?.(
        entity.entityId,
        focusPaperDetail?.title ?? entity.title,
      );
      return;
    }
    onOpenHotspotDetail?.(entity.entityId);
  }, [
    activeResolvedReference,
    focusPaperDetail?.title,
    onOpenHotspotDetail,
    onOpenPaperDetail,
  ]);

  const dialogExploreVisible = exploreTheory || theoryReturnActive;
  const dialogVisuallyCollapsed = dialogCollapsed && !dialogExploreVisible;
  const windowGeometryContentSuppressed = (
    windowGeometryTransitionActive || passiveWindowResizeActive
  );
  const dialogTextSuppressed = (
    dialogMotionPhase !== "visible" || windowGeometryContentSuppressed
  );
  const mountedImmersivePayload = mountedMode === "immersive"
    ? immersivePayload
    : null;
  const historicalVisualSource = Boolean(
    mountedImmersivePayload
    && (
      mountedImmersivePayload.visualSourceKind === "historical-v20"
      || mountedImmersivePayload.analysisFreshness === "stale-by-library-revision"
    ),
  );

  return (
    <section
      ref={pageRef}
      className={[
        "agent-dual-page",
        `agent-dual-page--shell-${shellPresentation}`,
        exploreTheory ? "agent-dual-page--explore" : "",
        theoryReturnActive ? "agent-dual-page--returning" : "",
        focusPresentation ? "agent-dual-page--focus-active" : "",
        historyOpen ? "agent-dual-page--history-open" : "",
      ].filter(Boolean).join(" ")}
      data-background-mode={preferredMode}
      data-mounted-mode={mountedMode ?? "none"}
      data-theory-availability={theoryAvailability.state}
      data-immersive-style={immersiveStyle}
      data-mounted-immersive-style={mountedImmersiveStyle ?? "none"}
      data-shell-presentation={shellPresentation}
      data-tool-workspace={toolWorkspaceOpen}
      data-tool-expanded={toolWorkspaceExpanded}
      data-tool-view={toolView}
      data-immersive-layout-version={agentImmersiveLayoutVersion(immersiveStyle)}
      data-renderer-count={mountedMode ? 1 : 0}
      data-immersive-flow-backend={immersiveMetrics?.backend ?? "pending"}
      data-immersive-flow-degradation={immersiveMetrics?.degradationReason ?? ""}
      data-visual-source-kind={mountedImmersivePayload?.visualSourceKind ?? ""}
      data-analysis-freshness={mountedImmersivePayload?.analysisFreshness ?? ""}
      data-source-library-revision={mountedImmersivePayload?.sourceLibraryRevision ?? ""}
      data-current-library-revision={mountedImmersivePayload?.currentLibraryRevision ?? ""}
      data-source-paper-count={mountedImmersivePayload?.sourcePaperCount ?? ""}
      data-current-paper-count={mountedImmersivePayload?.currentPaperCount ?? ""}
      data-theory-return-phase={theoryReturnPhase}
      data-focus-phase={focusRuntime.phase}
      data-focus-primary={focusRuntime.primaryId ?? ""}
      data-focus-mode={focusPresentation ? "sidera-explicit" : ""}
      data-focus-membership={focusRuntime.membership ?? ""}
      data-focus-progress={focusRuntime.progress.toFixed(4)}
      data-focus-route-phase={focusRuntime.routePhase ?? ""}
      data-focus-target-blend={(focusRuntime.targetBlend ?? 0).toFixed(4)}
      data-focus-camera-blend={(focusRuntime.cameraBlend ?? 0).toFixed(4)}
      data-focus-background-dim={(
        focusRuntime.backgroundDimBlend ?? 0
      ).toFixed(4)}
      data-focus-info-blend={(focusRuntime.infoBlend ?? 0).toFixed(4)}
      data-sidera-session-message={focusSession?.messageId ?? ""}
      data-sidera-session-index={focusSession?.currentIndex ?? -1}
      data-sidera-session-count={focusSession?.candidates.length ?? 0}
      data-history-open={historyOpen ? "true" : "false"}
      data-dialog-collapsed={dialogVisuallyCollapsed ? "true" : "false"}
      data-dialog-motion={dialogMotionPhase}
      data-window-geometry-transition={windowGeometryContentSuppressed ? "true" : "false"}
      data-sidera-focus-side={focusSession?.side ?? ""}
      data-sidera-focus-gap={focusSession?.composition.dialogGapPx ?? ""}
      data-sidera-focus-diameter={focusSession?.composition.targetDiameterPx ?? ""}
      data-sidera-dialog-collapsed={dialogVisuallyCollapsed ? "true" : "false"}
      style={{
        "--sidera-focus-dim": String(
          focusRuntime.backgroundDimBlend ?? 0,
        ),
        "--sidera-focus-x": `${(
          focusSession?.composition.normalizedAnchorX
          ?? (focusSession?.side === "left" ? 0.22 : 0.78)
        ) * 100}%`,
        "--sidera-focus-diameter": `${focusSession?.composition.targetDiameterPx ?? 200}px`,
      } as CSSProperties}
    >
      <div className="agent-dual-page__background" aria-hidden="true">
        {forceStaticBackground || backgroundSuspended ? (
          <div className="agent-dual-page__static-background" />
        ) : null}
        {!backgroundSuspended && mountedMode === "immersive" && immersivePayload ? (
          <AgentImmersiveStarfieldCanvas
            payload={immersivePayload}
            style={mountedImmersiveStyle ?? immersiveStyle}
            elapsedSeconds={immersiveElapsedByStyle[
              mountedImmersiveStyle ?? immersiveStyle
            ]}
            initialCheckpoint={mountedFlowCheckpointRef.current}
            forceAnalyticFallback={forceAnalyticFallback}
            reducedMotion={window.matchMedia("(prefers-reduced-motion: reduce)").matches}
            motionScale={shellPresentation === "workbench" ? 0.2 : 1}
            renderBudgetFps={shellPresentation === "workbench"
              ? SIDERA_WORKBENCH_RENDER_BUDGET_FPS
              : undefined}
            onElapsedSecondsChange={(value) => saveElapsed(
              mountedImmersiveStyle ?? immersiveStyle,
              value,
            )}
            onCheckpoint={(checkpoint) => saveFlowCheckpoint(
              mountedImmersiveStyle ?? immersiveStyle,
              checkpoint,
            )}
            onMetrics={setImmersiveMetrics}
            focus={focusPresentation}
            onFocusRuntime={handleFocusRuntime}
            onBackendFallback={lockAnalyticFallback}
            onReady={revealRenderer}
            onFatalError={(message) => {
              setBackgroundFailure({
                mode: "immersive",
                stage: "renderer",
                message,
              });
              setSwitching(false);
              setMaskVisible(false);
              if (!initialReadyReportedRef.current) {
                onInitialError?.(message);
              }
            }}
          />
        ) : null}
        {!backgroundSuspended && mountedMode === "theory" && theoryPayload ? (
          <AgentTheoryBackgroundCanvas
            payload={theoryPayload}
            interactionMode={exploreTheory ? "explore" : "ambient"}
            initialCameraPose={theoryPoseRef.current}
            resetToBestNonce={resetTheoryNonce}
            navigationRequest={theoryNavigationRequest}
            focus={focusPresentation}
            onFocusRuntime={handleFocusRuntime}
            onCameraPoseChange={(pose) => {
              if (
                focusPresentation
                || theoryNavigation.level !== "overview"
              ) {
                return;
              }
              theoryPoseRef.current = pose;
              try {
                window.sessionStorage.setItem(
                  theoryPoseStorageKey,
                  JSON.stringify(pose),
                );
              } catch {
                // Camera persistence is session-only best effort.
              }
            }}
            onNavigationStateChange={setTheoryNavigation}
            onReturnProgress={handleTheoryReturnProgress}
            onReady={revealRenderer}
            onRuntimeError={(message) => {
              if (message.includes("外围视野未达到")) {
                theoryPoseRef.current = undefined;
                try {
                  window.sessionStorage.removeItem(theoryPoseStorageKey);
                } catch {
                  // A stale near-field pose is also ignored in memory.
                }
              }
              setBackgroundFailure({
                mode: "theory",
                stage: "renderer",
                message,
              });
              setSwitching(false);
              setMaskVisible(false);
              if (!initialReadyReportedRef.current) {
                onInitialError?.(message);
              }
            }}
          />
        ) : null}
        <div className="agent-dual-page__vignette" />
        <div className="agent-dual-page__focus-dim" />
      </div>

      <div
        className={`agent-dual-page__switch-mask ${maskVisible && !backgroundSuspended ? "is-visible" : ""}`}
        aria-hidden="true"
      />

      <div className="agent-dual-page__controls">
        <button
          type="button"
          title={preferredMode === "immersive" ? "切换到理论背景" : "切换到沉浸背景"}
          disabled={switching}
          onClick={(event) => void switchBackground(
            preferredMode === "immersive" ? "theory" : "immersive",
            event.currentTarget,
          )}
        >
          {preferredMode === "immersive" ? <Orbit size={15} /> : <Sparkles size={15} />}
          <span>
            {theoryAvailability.state === "checking"
              ? "检查中"
              : preferredMode === "immersive"
                ? "理论"
                : "沉浸"}
          </span>
        </button>
        {preferredMode === "theory" ? (
          exploreTheory && theoryNavigation.level !== "overview" ? (
            <button
              type="button"
              title={theoryNavigation.level === "paper"
                ? theoryNavigation.paperFocusState === "entering"
                  ? "取消论文靠近"
                  : "返回热点星系"
                : "返回理论全图"}
              disabled={switching || theoryNavigation.transitioning}
              onClick={() => {
                requestTheoryNavigation(
                  theoryNavigation.level === "paper"
                    ? "return-system"
                    : "return-overview",
                );
              }}
            >
              <ArrowLeft size={15} />
              <span>
                {theoryNavigation.level === "paper"
                  ? theoryNavigation.paperFocusState === "entering"
                    ? "取消靠近"
                    : "返回星系"
                  : "返回全图"}
              </span>
            </button>
          ) : null
        ) : null}
        {preferredMode === "theory" ? (
          <button
            type="button"
            title={
              exploreTheory
                ? "退出探索布局"
                : theoryReturnActive
                  ? "返回探索布局"
                  : "探索理论星图"
            }
            disabled={switching}
            onClick={() => {
              if (exploreTheory) {
                beginTheoryExploreExit();
              } else if (theoryReturnActive) {
                applyTheoryDialogExploreAmount(1);
                setTheoryReturnPhase("idle");
                setTheoryReturnActive(false);
                setExploreTheory(true);
              } else {
                requestTheoryExplore();
              }
            }}
          >
            {exploreTheory ? <X size={15} /> : <Maximize2 size={15} />}
            <span>
              {exploreTheory
                ? "退出探索"
                : theoryReturnActive
                  ? "返回探索"
                  : "探索"}
            </span>
          </button>
        ) : null}
        <div className="agent-dual-page__more">
          <button
            type="button"
            title="更多"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((value) => !value)}
          >
            <MoreHorizontal size={16} />
          </button>
          {moreOpen ? (
            <div className="agent-dual-page__menu">
              {mountedImmersivePayload || dynamicFallbackNotice ? (
                <div
                  className="agent-dual-page__source-summary"
                  role="group"
                  aria-label="视觉来源"
                >
                  <span>视觉来源</span>
                  {mountedImmersivePayload ? (
                    <>
                      <strong>
                        {historicalVisualSource ? "历史 V20" : "当前 V20"}
                        {` · r${mountedImmersivePayload.sourceLibraryRevision}`}
                      </strong>
                      <small>
                        {`${mountedImmersivePayload.sourcePaperCount.toLocaleString("zh-CN")} 篇`}
                        {` · 当前库 r${mountedImmersivePayload.currentLibraryRevision}`}
                        {` / ${mountedImmersivePayload.currentPaperCount.toLocaleString("zh-CN")} 篇`}
                      </small>
                      {historicalVisualSource ? (
                        <small className="is-stale">非当前热点分析</small>
                      ) : null}
                    </>
                  ) : null}
                  {dynamicFallbackNotice ? <small>{dynamicFallbackNotice}</small> : null}
                </div>
              ) : null}
              {preferredMode === "immersive" ? (
                <div
                  className="agent-dual-page__immersive-style"
                  role="group"
                  aria-label="沉浸样式"
                >
                  <span>沉浸样式</span>
                  <div>
                    <button
                      type="button"
                      className={immersiveStyle === "star-river" ? "is-active" : ""}
                      aria-pressed={immersiveStyle === "star-river"}
                      onClick={() => void switchImmersiveStyle("star-river")}
                    >
                      流动星河
                    </button>
                    <button
                      type="button"
                      className={immersiveStyle === "random-field" ? "is-active" : ""}
                      aria-pressed={immersiveStyle === "random-field"}
                      onClick={() => void switchImmersiveStyle("random-field")}
                    >
                      随机星海
                    </button>
                  </div>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenRunCenter?.();
                }}
              >
                <MessageSquareText size={15} />
                Agent 运行中心
              </button>
              {developmentFixturesEnabled ? (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setFocusPanelOpen((value) => !value);
                  }}
                >
                  <Crosshair size={15} />
                  聚焦调试
                </button>
              ) : null}
              {preferredMode === "theory" && exploreTheory ? (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setResetTheoryNonce((value) => value + 1);
                  }}
                >
                  <Orbit size={15} />
                  重置理论视图
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void mountBackground(preferredMode, true);
                }}
              >
                <RefreshCw size={15} />
                重新加载背景
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {developmentFixturesEnabled && focusPanelOpen ? (
        <aside className="agent-dual-focus-panel" aria-label="Sidera 证据聚焦调试">
          <header>
            <strong>Sidera fixtures</strong>
            <button
              type="button"
              title="关闭聚焦调试"
              onClick={() => setFocusPanelOpen(false)}
            >
              <X size={14} />
            </button>
          </header>
          <div className="agent-dual-focus-panel__presets">
            <button
              type="button"
              disabled={!focusPaperPresets.sampled}
              onClick={() => {
                setFocusEntityKind("paper");
                if (focusPaperPresets.sampled) {
                  setFocusEntityId(focusPaperPresets.sampled);
                }
              }}
            >
              sampled
            </button>
            <button
              type="button"
              disabled={!focusPaperPresets.unsampled}
              onClick={() => {
                setFocusEntityKind("paper");
                if (focusPaperPresets.unsampled) {
                  setFocusEntityId(focusPaperPresets.unsampled);
                }
              }}
            >
              unsampled
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusEntityKind("paper");
                setFocusEntityId("fixture:active-only:paper-001");
              }}
            >
              active-only
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusEntityKind("paper");
                setFocusEntityId("fixture:missing:paper-does-not-exist");
              }}
            >
              missing
            </button>
            {focusHotspotPresets.map(({ label, hotspot }) => (
              <button
                key={label}
                type="button"
                title={hotspot.id}
                onClick={() => {
                  setFocusEntityKind("hotspot");
                  setFocusEntityId(hotspot.id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            <span>实体</span>
            <select
              value={focusEntityKind}
              onChange={(event) => setFocusEntityKind(
                event.target.value as AgentGalaxyFocusIntent["kind"],
              )}
            >
              <option value="paper">paper</option>
              <option value="hotspot">hotspot</option>
            </select>
          </label>
          <input
            value={focusEntityId}
            aria-label="聚焦实体 ID"
            onChange={(event) => setFocusEntityId(event.target.value)}
          />
          <input
            value={focusEvidenceInput}
            aria-label="证据实体 ID"
            placeholder="其他结构化实体 ID，以空格或逗号分隔"
            onChange={(event) => setFocusEvidenceInput(event.target.value)}
          />
          <div className="agent-dual-focus-panel__actions">
            <button
              type="button"
              onClick={() => appendDevAnswerFixture("complete")}
            >
              完整回答
            </button>
            <button
              type="button"
              onClick={() => appendDevAnswerFixture("streaming")}
            >
              流式回答
            </button>
            <button type="button" onClick={() => appendDevAnswerFixture("complete", true)}>
              溢出回答
            </button>
          </div>
          <div className="agent-dual-focus-panel__actions">
            <button
              type="button"
              disabled={!devAssistantMessages.some((message) => message.status === "streaming")}
              onClick={() => setDevAssistantMessages((current) => current.map((message) => (
                message.status === "streaming"
                  ? { ...message, status: "complete" }
                  : message
              )))}
            >
              完成流式
            </button>
            <button type="button" disabled={!focusPresentation} onClick={releaseFocus}>
              释放舞台
            </button>
          </div>
          <output>
            {[
              `phase=${focusRuntime.phase}`,
              `mode=${focusPresentation ? "explicit" : "idle"}`,
              `membership=${focusRuntime.membership ?? "pending"}`,
              `hotspot=${focusPresentation?.scene.primary.hotspotId ?? "-"}`,
              `vertex=${focusRuntime.targetVertexIndex ?? "-"}`,
              `slot=${focusRuntime.dynamicSlot ?? "-"}`,
              `side=${focusRuntime.contextSide ?? "-"}`,
              `camera=${focusRuntime.cameraState ?? "-"}`,
              `nav=${theoryNavigation.level}/${theoryNavigation.explorationState}/${theoryNavigation.paperFocusState}`,
              `progress=${focusRuntime.progress.toFixed(3)}`,
              focusRuntime.resolutionError
                ? `error=${focusRuntime.resolutionError}`
                : "",
            ].filter(Boolean).join(" · ")}
          </output>
        </aside>
      ) : null}

      {!dialogExploreVisible ? (
        <aside
          className="agent-conversation-drawer"
          aria-label="对话历史"
          aria-hidden={!historyOpen || dialogTextSuppressed}
          inert={!historyOpen || dialogTextSuppressed ? true : undefined}
        >
          <header className="agent-conversation-drawer__header">
            <div>
              <strong>对话历史</strong>
              <small>{conversations.length} 个会话</small>
            </div>
            <span className="agent-conversation-drawer__header-actions">
              <button type="button" title="新对话" disabled={conversationLoading} onClick={onNewConversation}>
                <Plus size={15} />
              </button>
              <button ref={historyCloseButtonRef} type="button" title="关闭对话历史" aria-label="关闭对话历史"
                onClick={() => void requestHistoryOpen(false)}>
                <X size={15} />
              </button>
            </span>
          </header>
          <label className="agent-conversation-drawer__search">
            <Search size={14} />
            <input
              value={historyQuery}
              onChange={(event) => setHistoryQuery(event.target.value)}
              placeholder="搜索标题"
              aria-label="搜索对话标题"
            />
          </label>
          <div className="agent-conversation-drawer__tabs" role="tablist" aria-label="对话状态">
            <button
              type="button"
              role="tab"
              aria-selected={historyTab === "active"}
              onClick={() => setHistoryTab("active")}
            >
              活动
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={historyTab === "archived"}
              onClick={() => setHistoryTab("archived")}
            >
              已归档
            </button>
          </div>
          <div className="agent-conversation-drawer__list" aria-busy={conversationLoading}>
            {conversationLoading ? <p className="agent-conversation-drawer__empty">正在读取会话…</p> : null}
            {!conversationLoading && filteredConversations.length === 0 ? (
              <p className="agent-conversation-drawer__empty">
                {historyQuery.trim() ? "没有匹配的会话。" : historyTab === "active" ? "暂无活动会话。" : "归档区为空。"}
              </p>
            ) : null}
            {filteredConversations.map((conversation) => (
              <article
                key={conversation.id}
                className={[
                  "agent-conversation-item",
                  conversation.id === activeConversationId ? "is-active" : "",
                ].filter(Boolean).join(" ")}
              >
                <button
                  type="button"
                  className="agent-conversation-item__open"
                  disabled={conversationLoading}
                  onClick={() => {
                    if (conversation.id === activeConversationId) void requestHistoryOpen(false);
                    else onSelectConversation?.(conversation.id);
                  }}
                >
                  <strong>{conversation.title}</strong>
                  {conversationActivities[conversation.id] && <span role="status">{
                    ({ generating: "生成中", "awaiting-approval": "等待你的批准", "awaiting-auth": "等待登录", complete: "已完成",
                      cancelled: "已停止", failed: "失败" } as const)[conversationActivities[conversation.id]]
                  }</span>}
                  <span>
                    {conversation.turnCount} 轮 · {new Date(conversation.updatedAtMs).toLocaleString("zh-CN", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {!conversation.contextAvailable && conversation.turnCount > 0 ? (
                    <small>上下文不可恢复</small>
                  ) : null}
                </button>
                <div className="agent-conversation-item__actions">
                  <button
                    type="button"
                    title="重命名"
                    onClick={() => {
                      const title = window.prompt("输入新的会话标题", conversation.title);
                      if (title?.trim() && title.trim() !== conversation.title) {
                        onRenameConversation?.(conversation.id, title);
                      }
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                  {conversation.status === "active" ? (
                    <button
                      type="button"
                      title="归档"
                      onClick={() => onArchiveConversation?.(conversation.id)}
                    >
                      <Archive size={12} />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        title="恢复"
                        onClick={() => onRestoreConversation?.(conversation.id)}
                      >
                        <RotateCcw size={12} />
                      </button>
                      <button
                        type="button"
                        title="永久删除"
                        onClick={() => onDeleteConversation?.(conversation.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        </aside>
      ) : null}

      <main
        ref={dialogRef}
        className={[
          "agent-dual-dialog",
          dialogVisuallyCollapsed ? "agent-dual-dialog--collapsed" : "",
          historyOpen ? "agent-dual-dialog--history-open" : "",
        ].filter(Boolean).join(" ")}
        aria-label="Sidera 科研 Agent 输入区"
        aria-busy={dialogTextSuppressed}
        aria-hidden={toolWorkspaceOpen && historyOpen ? true : undefined}
        inert={dialogTextSuppressed || toolWorkspaceOpen && (historyOpen || toolWorkspaceExpanded || narrowTools && toolView === "tool") ? true : undefined}
      >
        {!dialogExploreVisible ? (
          <div
            className="agent-dual-dialog__reading-shell"
            aria-hidden={dialogCollapsed || dialogTextSuppressed}
          >
            <div className="agent-dual-dialog__reading-content">
            <header className="agent-dual-dialog__header">
              <span className="agent-dual-dialog__signal" />
              <div>
                <strong>Sidera</strong>
                <small>
                  {activeConversation?.title ?? "科研 Agent"} · {preferredMode === "immersive" ? "沉浸星海" : "理论星图"}
                  </small>
              </div>
              <div className="agent-dual-dialog__header-actions">
                <button
                  type="button"
                  className="agent-dual-dialog__history-toggle"
                  title={historyOpen ? "关闭历史" : "打开历史"}
                  aria-expanded={historyOpen}
                  onClick={() => void requestHistoryOpen(!historyOpen)}
                >
                  <History size={14} />
                </button>
                <button
                  type="button"
                  className="agent-dual-dialog__new"
                  title="新对话"
                  disabled={conversationLoading}
                  onClick={onNewConversation}
                >
                  <Plus size={14} />
                </button>
                {!toolWorkspaceOpen && <button
                  type="button"
                  className="agent-dual-dialog__collapse"
                  title="收起对话"
                  onClick={() => void requestDialogCollapsed(true)}
                >
                  <Minimize2 size={14} />
                </button>}
              </div>
            </header>
            <div
              ref={historyRef}
              className="agent-dual-dialog__history"
              data-empty={visibleConversationTurns.length === 0}
              aria-live="polite"
              onScroll={(event) => {
                rememberConversationScroll(event.currentTarget);
              }}
            >
              {!visibleConversationTurns.length ? (
                <p className="agent-dual-dialog__empty">
                  在本地文献空间中提出研究问题。
                </p>
              ) : null}
              {visibleConversationTurns.map((turn) => {
                const message = turn.assistant;
                const resolution = answerResolutions[message.id];
                const referenceFocus = describeAgentReferenceFocus(message, resolution, Boolean(onOpenTool && onOpenPaperDetail));
                const references = normalizeSideraReferences(message.entityRefs);
                const isActive = focusSession?.messageId === message.id;
                const activeCount = isActive ? focusSession.candidates.length : 0;
                return (
                  <section className="sidera-conversation-turn" key={turn.id} data-turn-id={turn.id}>
                    <div className="sidera-user-record">
                      <span>你</span>
                      <p>{turn.userText}</p>
                      {turn.researchScopeLabel && <small className="agent-research-scope-record">{turn.researchScopeLabel}</small>}
                    </div>
                    <article
                      className={[
                        "sidera-answer",
                        isActive ? "is-focused" : "",
                      ].filter(Boolean).join(" ")}
                      data-message-status={message.status}
                      data-focus-ready={
                        resolution?.status === "ready"
                        && resolution.entities.length > 0
                          ? "true"
                          : "false"
                      }
                    >
                    <header>
                      <span>Sidera</span>
                      <small>
                        {referenceFocus.progressLabel ?? assistantStatusLabel(message)}
                      </small>
                    </header>
                    <div className="sidera-answer__markdown">
                      {message.markdown ? <SideraMarkdown>{message.markdown}</SideraMarkdown> : null}
                    </div>
                    {references.length ? (
                      <div className="sidera-answer__citations" aria-label="结构化引用">
                        {references.map((reference) => {
                          const documentEvidence = reference.kind === "document-anchor"
                            && Boolean(reference.anchor)
                            && Boolean(reference.paperId)
                            && Boolean(reference.documentVersionId);
                          const institutionEvidence = reference.kind === "institution-abstract" && Boolean(reference.institutionEvidence);
                          const missing = resolution?.missing.some((candidate) => (
                            candidate.entityId === reference.entityId
                            && candidate.kind === reference.kind
                          ));
                          const resolved = resolution?.entities.some(({ entity }) => (
                            entity.entityId === reference.entityId
                            && entity.kind === reference.kind
                          ));
                          return (
                            <button
                              key={`${reference.kind}:${reference.entityId}`}
                              type="button"
                              title={missing ? "本地库未找到" : reference.relationSummary}
                              disabled={
                                message.status !== "complete"
                                || (institutionEvidence ? !onOpenInstitutionEvidence : documentEvidence
                                  ? !onOpenDocumentEvidence
                                  : !onOpenTool && (resolution?.status !== "ready" || !resolved))
                              }
                              onClick={() => {
                                if (institutionEvidence) { onOpenInstitutionEvidence?.(reference); return; }
                                if (documentEvidence) {
                                  onOpenDocumentEvidence?.(reference);
                                  return;
                                }
                                if (onOpenTool && reference.kind === "paper") { onOpenPaperDetail?.(reference.entityId); return; }
                                if (onOpenTool && reference.kind === "hotspot") { onOpenHotspotDetail?.(reference.entityId); return; }
                                void activateMessageFocus(message, reference.entityId);
                              }}
                            >
                              <span>[{reference.citationIndex ?? reference.mentionOrder + 1}]</span>
                              {missing
                                ? "本地库未找到"
                                : `${referenceLabel(reference)}证据`}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                    {message.status === "complete"
                    && !toolWorkspaceOpen && references.some((reference) => reference.kind === "paper" || reference.kind === "hotspot") ? (
                      <div className="sidera-answer__focus-controls">
                        {isActive && activeCount === 1 ? (
                          <button
                            type="button"
                            className="is-primary"
                            onClick={releaseFocus}
                          >
                            <X size={13} />
                            关闭
                          </button>
                        ) : isActive && activeCount > 1 ? (
                          <div className="sidera-answer__carousel">
                            {focusSession.currentIndex < activeCount - 1 ? (
                              <button
                                type="button"
                                className="is-primary"
                                title="下一颗"
                                onClick={() => retargetFocus(focusSession.currentIndex + 1)}
                              >
                                <ChevronRight size={14} />
                                下一颗
                              </button>
                            ) : null}
                            <button
                              type="button"
                              title="关闭证据舞台"
                              onClick={releaseFocus}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="is-primary"
                            disabled={
                              resolution?.status !== "ready"
                              || resolution.entities.length === 0
                            }
                            onClick={() => void activateMessageFocus(message)}
                          >
                            <Crosshair size={13} />
                            {resolution?.status === "resolving"
                              ? "正在核验…"
                              : references[0]?.kind === "hotspot"
                                ? "聚焦该热点"
                                : "聚焦该论文"}
                          </button>
                        )}
                      </div>
                    ) : null}
                    <AgentReferenceFocusNotice notice={referenceFocus.notice} />
                    {message.status === "complete"
                    && message.citationStatus === "unverified" ? (
                      <small className="sidera-answer__error">
                        引用未通过结构化核验，当前回答不提供可点击引用或聚焦入口。
                      </small>
                      ) : null}
                    {message.evidenceGateStatus === "invalid" ? (
                      <small className="sidera-answer__error">
                        本轮证据未通过完成核验，未生成可点击引用或聚焦入口。
                      </small>
                    ) : null}
                    {["failed", "cancelled", "interrupted"].includes(message.status) ? (
                      <div className="sidera-answer__focus-controls">
                        <button type="button" disabled={conversationGenerating}
                          title="仅填回问题，请确认当前研究范围后手动发送"
                          onClick={() => {
                            setDraft(turn.userText);
                            requestAnimationFrame(() => {
                              const input = composerTextareaRef.current;
                              if (input) { resizeComposerTextarea(input); input.focus(); }
                            });
                          }}>重新填入问题</button>
                      </div>
                    ) : null}
                    </article>
                  </section>
                );
              })}
            </div>
            </div>
          </div>
        ) : null}
        {toolApproval && !dialogExploreVisible ? (
          <div
            className="agent-dual-dialog__approval-shell"
            aria-hidden={dialogCollapsed || dialogTextSuppressed}
          >
            <section className="sidera-tool-approval" role="alert" aria-live="assertive">
              <header>
                <span>需要你的批准</span>
                <small>仅对本次工具调用有效</small>
              </header>
              <strong>{toolApproval.summary}</strong>
              {toolApproval.target ? <p>目标：{toolApproval.target}</p> : null}
              {toolApproval.command ? (
                <pre><code>{toolApproval.command}</code></pre>
              ) : null}
              {toolApproval.diffPreview ? (
                <details>
                  <summary>查看差异预览</summary>
                  <pre><code>{toolApproval.diffPreview}</code></pre>
                </details>
              ) : null}
              <div>
                <button type="button" onClick={() => onDecideToolApproval?.("rejected")}>
                  <X size={13} />
                  拒绝
                </button>
                <button
                  type="button"
                  className="is-primary"
                  onClick={() => onDecideToolApproval?.("approved")}
                >
                  <Check size={13} />
                  仅批准本次
                </button>
              </div>
            </section>
          </div>
        ) : null}
        {pendingReadingDraft && <AgentReadingDraftConfirm intent={pendingReadingDraft}
          onKeep={() => { setPendingReadingDraft(null); composerTextareaRef.current?.focus(); }}
          onUse={() => useReadingDraft(pendingReadingDraft)} />}
        {pendingInstitutionSource && <section className="agent-reading-draft-confirm" role="group" aria-label="在线范围切换确认">
          <p>已有问题绑定了其他研究范围。文字会保留，请确认下一轮使用的范围。</p>
          <div><button onClick={() => { setPendingInstitutionSource(false); composerTextareaRef.current?.focus(); }}>保留现有问题与范围</button>
            <button onClick={() => { setPendingInstitutionSource(false); onChooseInstitutionSource?.(); composerTextareaRef.current?.focus(); }}>保留文字，使用武大在线范围</button></div>
        </section>}
        {researchScopeRestoreIssue && <div role="alert">
          <span>{researchScopeRestoreIssue}</span>
          <button onClick={onClearResearchContext}>明确移除范围，保留草稿</button>
        </div>}
        {researchContext && <div className="agent-research-scope" aria-label="当前研究范围">
          <span title={researchContext.label}>{researchContext.label}</span>
          <button title="移除研究范围" aria-label="移除研究范围" onClick={onClearResearchContext}><X size={13} /></button>
        </div>}
        <div className="agent-dual-dialog__composer">
          <div className="agent-dual-dialog__composer-track">
            <div className="agent-dual-dialog__composer-actions">
              {onOpenTool && <AgentResearchToolLauncher open={toolMenuOpen} workspaceOpen={toolWorkspaceOpen}
                onOpenChange={setToolMenuOpen}
                onSelect={(tool) => { setToolView("tool"); onOpenTool(tool); if (tool === "institution") requestInstitutionSource(); }}
                onCloseWorkspace={() => { showToolConversation(); onCloseTools?.(); }} />}
              {dialogCollapsed && !dialogExploreVisible ? (
                <>
                  <button
                    type="button"
                    className="agent-dual-dialog__history-toggle"
                    title={historyOpen ? "关闭历史" : "打开历史"}
                    aria-expanded={historyOpen}
                    onClick={() => void requestHistoryOpen(!historyOpen)}
                  >
                    <History size={14} />
                  </button>
                  <button
                    type="button"
                    className="agent-dual-dialog__restore"
                    title="展开对话"
                    onClick={() => void requestDialogCollapsed(false)}
                  >
                    <Eye size={14} />
                  </button>
                </>
              ) : null}
            </div>
            <textarea
              ref={composerTextareaRef}
              value={draft}
              rows={1}
              aria-label="输入研究问题"
              placeholder={dialogExploreVisible ? "在理论星图中输入问题…" : "输入研究问题，Shift + Enter 换行"}
              onChange={(event) => {
                setDraft(event.target.value);
                resizeComposerTextarea(event.currentTarget);
              }}
              onKeyDown={handleInputKeyDown}
            />
            <button
              type="button"
              title={conversationGenerating ? "停止生成" : "提交"}
              disabled={!conversationGenerating && (!draft.trim() || conversationLoading || Boolean(researchScopeRestoreIssue))}
              onClick={conversationGenerating ? onStopGeneration : submitPrompt}
            >
              {conversationGenerating ? <Square size={14} /> : <Send size={15} />}
            </button>
          </div>
        </div>
        {!dialogExploreVisible ? (
          <div
            className="agent-dual-dialog__footer-shell"
            aria-hidden={dialogCollapsed || dialogTextSuppressed}
          >
            <footer>
              <span className={conversationError ? "is-error" : ""}>
                {conversationError || (
                  sessionStats
                    ? `上下文 ${sessionStats.contextUsage?.percent?.toFixed(0) ?? "—"}% · 输入 ${sessionStats.tokens.input} · 输出 ${sessionStats.tokens.output} · 缓存读取 ${sessionStats.tokens.cacheRead || "未检测到"}`
                    : "Pi 本地 RAG · 可审计文件与 HTTPS 工具 · 变更操作逐次审批"
                )}
              </span>
              {conversationError && onOpenSettings ? (
                <button type="button" onClick={onOpenSettings}>打开设置</button>
              ) : (
                <kbd>{conversationGenerating ? "生成中" : "Enter"}</kbd>
              )}
            </footer>
          </div>
        ) : null}
      </main>
      {toolWorkspaceOpen && <div className="agent-research-tabs" aria-label="对话与工具">
        <button aria-pressed={toolView === "conversation"} onClick={showToolConversation}>对话{conversationGenerating ? " · 生成中" : ""}</button>
        <button aria-pressed={toolView === "tool"} onClick={() => { setHistoryOpen(false); setToolView("tool"); }}>工具</button>
      </div>}
      {(toolWorkspaceOpen && (!narrowTools || toolView === "tool") || retainToolPanel) &&
        <section className="agent-research-workspace" aria-label="研究工具"
          hidden={!toolWorkspaceOpen || narrowTools && toolView !== "tool"}
          aria-hidden={!toolWorkspaceOpen || narrowTools && toolView !== "tool"}
          inert={!toolWorkspaceOpen || narrowTools && toolView !== "tool"}>
          {mountedMode && toolWorkspaceOpen ? <p role="status">正在切换研究工具…</p> : null}
          {(!mountedMode || retainToolPanel) && toolPanel?.(showToolConversation,
            toolWorkspaceOpen && (!narrowTools || toolView === "tool") && !mountedMode)}
        </section>}

      {focusSession && activeResolvedReference ? (
        <aside
          ref={evidenceCardRef}
          className={[
            "sidera-evidence-card",
            focusSession.side === "left"
              ? "sidera-evidence-card--right"
              : "sidera-evidence-card--left",
          ].join(" ")}
          aria-label="Sidera 核心证据信息"
          data-entity-kind={activeResolvedReference.entity.kind}
          data-entity-id={activeResolvedReference.entity.entityId}
          style={{
            "--sidera-info-blend": String(
              focusRuntime.phase === "hold"
                ? 1
                : focusRuntime.infoBlend ?? 0,
            ),
            pointerEvents: (
              focusRuntime.phase === "hold"
              || (focusRuntime.infoBlend ?? 0) > 0.05
            ) ? "auto" : "none",
          } as CSSProperties}
        >
          <header>
            <span>
              {activeResolvedReference.entity.kind === "paper"
                ? <BookOpen size={15} />
                : <Atom size={15} />}
              {activeResolvedReference.entity.kind === "paper" ? "论文证据" : "研究热点"}
            </span>
            <small>{membershipLabel(activeResolvedReference.entity.membership)}</small>
          </header>
          <h2>
            {activeResolvedReference.entity.kind === "paper"
              ? focusPaperDetail?.title
                ?? activeResolvedReference.entity.title
                ?? activeResolvedReference.entity.entityId
              : activeHotspotDetail?.title
                ?? activeResolvedReference.entity.title
                ?? activeResolvedReference.entity.entityId}
          </h2>
          {activeResolvedReference.entity.kind === "paper" ? (
            <>
              <p className="sidera-evidence-card__meta">
                {[
                  focusPaperDetail?.authors,
                  focusPaperDetail?.year ?? activeResolvedReference.entity.year,
                  focusPaperDetail?.source,
                ].filter(Boolean).join(" · ") || "文献信息读取中"}
              </p>
              <p>
                {focusPaperDetailStatus === "loading"
                  ? "正在从本地论文库读取完整信息…"
                  : compactText(
                    focusPaperDetail?.abstract,
                    260,
                  ) || "当前论文暂无可用摘要。"}
              </p>
              <dl>
                <div>
                  <dt>所属热点</dt>
                  <dd>{activeHotspotDetail?.title ?? activeResolvedReference.entity.hotspotId ?? "未分类"}</dd>
                </div>
              </dl>
            </>
          ) : (
            <>
              <p className="sidera-evidence-card__meta">
                {[
                  activeHotspotDetail?.field ?? activeResolvedReference.entity.field,
                  activeHotspotDetail ? `${activeHotspotDetail.paperCount} 篇论文` : undefined,
                  activeHotspotDetail?.trend,
                ].filter(Boolean).join(" · ")}
              </p>
              <p>{compactText(activeHotspotDetail?.summary, 240) || "当前热点暂无摘要。"}</p>
              {activeHotspotDetail?.keywords.length ? (
                <div className="sidera-evidence-card__keywords">
                  {activeHotspotDetail.keywords.slice(0, 6).map((keyword) => (
                    <span key={keyword}>{keyword}</span>
                  ))}
                </div>
              ) : null}
            </>
          )}
          <blockquote>
            {activeResolvedReference.reference.relationSummary
              || focusedMessage?.markdown
              || "该对象与当前回答直接相关。"}
          </blockquote>
          <div className="sidera-evidence-card__actions">
            <button
              type="button"
              disabled={
                activeResolvedReference.entity.kind === "paper"
                  ? !onOpenPaperDetail
                  : !onOpenHotspotDetail
              }
              onClick={openFocusedDetail}
            >
              <ExternalLink size={13} />
              打开完整详情
            </button>
            {preferredMode === "immersive" ? (
              <button
                type="button"
                disabled={switching}
                onClick={(event) => void switchBackground("theory", event.currentTarget)}
              >
                <Orbit size={13} />
                查看语义位置
              </button>
            ) : null}
          </div>
        </aside>
      ) : null}

      {allObjectsMessageId && allObjectsResolution?.status === "ready" ? (
        <div className="sidera-object-browser" role="dialog" aria-modal="true">
          <button
            type="button"
            className="sidera-object-browser__scrim"
            aria-label="关闭全部对象"
            onClick={() => setAllObjectsMessageId("")}
          />
          <section>
            <header>
              <div>
                <strong>本回答涉及的对象</strong>
                <small>{allObjectsResolution.entities.length} 个本地实体</small>
              </div>
              <button type="button" onClick={() => setAllObjectsMessageId("")}>
                <X size={15} />
              </button>
            </header>
            <div>
              {allObjectsResolution.entities.map(({ entity, reference }) => (
                <button
                  key={`${entity.kind}:${entity.entityId}`}
                  type="button"
                  onClick={() => {
                    const message = visibleAssistantMessages.find((candidate) => (
                      candidate.id === allObjectsMessageId
                    ));
                    if (message) {
                      void activateMessageFocus(message, entity.entityId);
                    }
                  }}
                >
                  <span>{referenceLabel(reference)}</span>
                  <strong>{entity.title ?? entity.entityId}</strong>
                  <small>{reference.relationSummary}</small>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {theoryAvailabilityVisible ? (
        <section
          className="agent-dual-page__availability"
          role="dialog"
          aria-modal="false"
          aria-labelledby="agent-theory-availability-title"
          aria-describedby="agent-theory-availability-description"
        >
          <strong id="agent-theory-availability-title">
            {theoryAvailability.state === "not-ready"
              ? "理论星图待更新"
              : "理论载荷读取失败"}
          </strong>
          <span id="agent-theory-availability-description">
            {theoryAvailability.message}
          </span>
          <div className="agent-dual-page__availability-actions">
            <button
              ref={theoryAvailabilityContinueRef}
              type="button"
              onClick={dismissTheoryAvailability}
            >
              <Sparkles size={14} />
              继续沉浸
            </button>
            {onOpenPipeline ? (
              <button
                type="button"
                onClick={() => {
                  setTheoryAvailability({ state: "idle", message: "" });
                  onOpenPipeline();
                }}
              >
                <Atom size={14} />
                前往分析流水线
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {backgroundFailure ? (
        <div className="agent-dual-page__error" role="alert">
          <strong>
            {backgroundFailure.mode === "theory" ? "理论" : "沉浸"}
            {backgroundFailure.stage === "payload"
              ? "背景载荷读取失败"
              : "背景渲染失败"}
          </strong>
          <span>{backgroundFailure.message}</span>
          <button
            type="button"
            onClick={() => void mountBackground(backgroundFailure.mode, false)}
          >
            <RefreshCw size={14} />
            重试
          </button>
        </div>
      ) : null}
    </section>
  );
}
