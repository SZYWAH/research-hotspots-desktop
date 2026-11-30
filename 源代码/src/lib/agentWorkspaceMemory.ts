import type { AgentResearchContext } from "./agentResearchWorkspace.ts";
import type { DocumentReaderManifest, DocumentPageText } from "./documentReaderContract.ts";

export type ScopeRestoreResult =
  | { status: "ready"; context: AgentResearchContext | null }
  | { status: "invalid"; message: string }
  | { status: "superseded" };
type ScopeSlot = { context: AgentResearchContext | null; revision: number; blocked: string; checking: boolean };
function descriptor(context: AgentResearchContext | null) {
  if (!context) return null;
  const copy = structuredClone(context);
  if (copy.kind === "document" && copy.readingContext.anchor) {
    // Retain offsets, fingerprint, hash and geometry, not the original passage.
    copy.readingContext.anchor.quote = "";
    copy.readingContext.anchor.prefix = "";
    copy.readingContext.anchor.suffix = "";
  }
  return copy;
}

/** App-owned, memory only. No storage, answers, original text, approvals or workers. */
export class AgentWorkspaceMemory {
  private drafts = new Map<string, string>();
  private scopes = new Map<string, ScopeSlot>();
  private epoch = 0;
  key(workspaceKey: string, conversationId?: string | null) {
    return JSON.stringify([workspaceKey, conversationId ?? "pending"]);
  }
  draft(workspaceKey: string, conversationId?: string | null) {
    return this.drafts.get(this.key(workspaceKey, conversationId)) ?? "";
  }
  writeDraft(workspaceKey: string, conversationId: string | null | undefined, text: string) {
    const key = this.key(workspaceKey, conversationId);
    if (text) this.drafts.set(key, text); else this.drafts.delete(key);
  }
  rememberScope(workspaceKey: string, conversationId: string | null | undefined, context: AgentResearchContext | null) {
    const key = this.key(workspaceKey, conversationId);
    const previous = this.scopes.get(key);
    this.scopes.set(key, { context: descriptor(context),
      revision: (previous?.revision ?? 0) + 1, blocked: "", checking: false });
  }
  scope(workspaceKey: string, conversationId?: string | null) {
    const value = this.scopes.get(this.key(workspaceKey, conversationId))?.context;
    return value ? structuredClone(value) : null;
  }
  blockReason(workspaceKey: string, conversationId?: string | null) {
    const slot = this.scopes.get(this.key(workspaceKey, conversationId));
    return slot?.checking ? "正在核验恢复的研究范围，请稍候。" : slot?.blocked ?? "";
  }
  invalidateRestores() {
    this.epoch += 1;
    for (const slot of this.scopes.values()) slot.checking = false;
  }
  async restoreScope(workspaceKey: string, conversationId: string | null | undefined,
    validate: (context: AgentResearchContext) => Promise<AgentResearchContext>): Promise<ScopeRestoreResult> {
    const key = this.key(workspaceKey, conversationId);
    const slot = this.scopes.get(key);
    if (!slot?.context) return slot?.blocked ? { status: "invalid", message: slot.blocked } : { status: "ready", context: null };
    const epoch = this.epoch;
    const revision = ++slot.revision;
    slot.checking = true;
    const current = () => this.epoch === epoch && this.scopes.get(key) === slot && slot.revision === revision;
    try {
      const context = await validate(structuredClone(slot.context));
      if (!current()) return { status: "superseded" };
      slot.context = descriptor(context); slot.checking = false; slot.blocked = "";
      return { status: "ready", context: structuredClone(context) };
    } catch {
      if (!current()) return { status: "superseded" };
      slot.context = null; slot.checking = false;
      slot.blocked = "原研究范围已失效或无法核验，已清除范围并保留草稿。请重新选择范围，或明确移除范围后发送。";
      return { status: "invalid", message: slot.blocked };
    }
  }
}

export type ScopeValidationSource = {
  paperExists: (paperId: string) => Promise<boolean>;
  hotspotExists: (snapshotId: string, hotspotId: string) => Promise<boolean>;
  manifest: (paperId: string, versionId: string) => Promise<DocumentReaderManifest>;
  pageText: (paperId: string, versionId: string, pageIndex: number, sourceKind: "native" | "ocr") => Promise<DocumentPageText>;
};

/** Exact source checks, never selecting another version or broadening scope. */
export async function validateRememberedResearchScope(context: AgentResearchContext,
  workspaceKey: string, projectId: string, source: ScopeValidationSource, captureIdentity = false) {
  if (context.workspaceKey !== workspaceKey) throw new Error("SCOPE_WORKSPACE_MISMATCH");
  if (context.kind === "institution") {
    if (context.institutionContext.institutionId !== "whu") throw new Error("SCOPE_INSTITUTION_MISMATCH");
    return context; // Only the source choice, never a live search/authentication task.
  }
  if (context.kind === "hotspot") {
    if (!await source.hotspotExists(context.snapshotId, context.hotspotId)) throw new Error("SCOPE_SNAPSHOT_STALE");
    return context;
  }
  const paperId = context.kind === "paper" ? context.paperId : context.readingContext.paperId;
  if (!await source.paperExists(paperId)) throw new Error("SCOPE_PAPER_UNAVAILABLE");
  if (context.kind === "paper") return context;
  const reading = context.readingContext;
  const manifest = await source.manifest(paperId, reading.documentVersionId);
  const version = manifest.versions.find(value => value.id === reading.documentVersionId);
  const expected = context.documentSha256 ?? reading.anchor?.documentSha256;
  if (manifest.projectId !== projectId || manifest.paperId !== paperId
    || manifest.documentVersionId !== reading.documentVersionId || !version?.sha256
    || (!expected && !captureIdentity) || (expected && version.sha256 !== expected)
    || (reading.pageIndex !== undefined && (!Number.isInteger(reading.pageIndex) || reading.pageIndex < 0 || reading.pageIndex >= manifest.pageCount))
    || (reading.kind === "selected-anchor" && (!reading.anchor
      || reading.anchor.documentVersionId !== reading.documentVersionId || reading.anchor.documentSha256 !== version.sha256
      || reading.anchor.pageIndex !== reading.pageIndex))) throw new Error("SCOPE_VERSION_IDENTITY_MISMATCH");
  const restored = { ...context, documentSha256: version.sha256, readingContext: structuredClone(reading) };
  const anchor = restored.readingContext.anchor;
  if (reading.kind === "selected-anchor" && anchor) {
    const page = await source.pageText(paperId, reading.documentVersionId, anchor.pageIndex, anchor.sourceKind);
    const quote = page.text.slice(anchor.startOffsetUtf16, anchor.endOffsetUtf16);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(quote))))
      .map(value => value.toString(16).padStart(2, "0")).join("");
    if (page.documentVersionId !== reading.documentVersionId || page.documentSha256 !== version.sha256
      || page.pageIndex !== anchor.pageIndex || page.sourceKind !== anchor.sourceKind
      || !Number.isInteger(anchor.startOffsetUtf16) || anchor.startOffsetUtf16 < 0
      || !Number.isInteger(anchor.endOffsetUtf16) || anchor.endOffsetUtf16 > page.text.length
      || anchor.endOffsetUtf16 <= anchor.startOffsetUtf16 || !quote || hash !== anchor.quoteSha256) throw new Error("SCOPE_ANCHOR_STALE");
    anchor.quote = quote;
  }
  return restored;
}
