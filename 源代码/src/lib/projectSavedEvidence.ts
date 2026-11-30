import type { DocumentEvidenceAnchor, DocumentReaderService, SideraReadingContextScope } from "./documentReaderContract.ts";
import { validateDocumentEvidenceTarget, validateDocumentEvidenceText } from "./documentEvidenceNavigation.ts";

export type ProjectEvidenceCursor = { updatedAtMs: number; id: string };
export type ProjectEvidenceItem = {
  id: string; projectId: string; paperId: string; documentVersionId: string; documentSha256: string;
  label?: string | null; noteText?: string | null; quotePreview: string;
  pageIndex: number | null; pageLabel: string | null; sourceKind: string | null;
  anchorState: "stored" | "corrupt"; storedStatus: string; createdAtMs: number; updatedAtMs: number;
};
export type ProjectEvidencePage = { items: ProjectEvidenceItem[]; nextCursor: ProjectEvidenceCursor | null };
export type ProjectEvidenceDetail = Pick<ProjectEvidenceItem, "id" | "projectId" | "paperId" | "documentVersionId"
  | "documentSha256" | "label" | "noteText" | "createdAtMs" | "updatedAtMs"> & { anchor: DocumentEvidenceAnchor };
export type ProjectEvidenceTarget = { databaseDir: string; projectId: string };
export type ProjectEvidenceQuery = ProjectEvidenceTarget & {
  query: string; paperId?: string; limit: number; cursor?: ProjectEvidenceCursor | null;
};
export type ProjectEvidenceService = {
  query: (input: ProjectEvidenceQuery, signal: AbortSignal) => Promise<ProjectEvidencePage>;
  get: (input: ProjectEvidenceTarget & { evidenceId: string }, signal: AbortSignal) => Promise<ProjectEvidenceDetail>;
  titles: (input: ProjectEvidenceTarget & { ids: string[] }, signal: AbortSignal) => Promise<Record<string, string>>;
};
export type AgentEvidenceViewState = {
  query: string; paperId: string; paperTitle: string; cursors: (ProjectEvidenceCursor | null)[];
  selectedId: string; scrollOffset: number; refreshRevision: number;
};
export const emptyAgentEvidenceView = (): AgentEvidenceViewState => ({
  query: "", paperId: "", paperTitle: "", cursors: [null], selectedId: "", scrollOffset: 0, refreshRevision: 0,
});
export function resetEvidenceSearch(view: AgentEvidenceViewState, query: string, paperId = view.paperId,
  paperTitle = view.paperTitle): AgentEvidenceViewState {
  return { ...view, query, paperId, paperTitle, cursors: [null], selectedId: "", scrollOffset: 0 };
}
export function changeEvidencePage(view: AgentEvidenceViewState, next: ProjectEvidenceCursor | null,
  direction: "next" | "previous"): AgentEvidenceViewState {
  if (direction === "previous" && view.cursors.length < 2 || direction === "next" && !next) return view;
  return { ...view, cursors: direction === "previous" ? view.cursors.slice(0, -1)
    : [...view.cursors, structuredClone(next)], selectedId: "", scrollOffset: 0 };
}
export function validateProjectEvidencePage(page: ProjectEvidencePage, input: ProjectEvidenceQuery) {
  if (!Array.isArray(page.items) || page.items.length > input.limit || page.items.some((item) =>
    item.projectId !== input.projectId || !item.id || !item.paperId || !item.documentVersionId
    || (input.paperId && item.paperId !== input.paperId) || !["stored", "corrupt"].includes(item.anchorState))
    || new Set(page.items.map((item) => item.id)).size !== page.items.length
    || (page.nextCursor && (!page.items.length || page.nextCursor.id !== page.items.at(-1)!.id
      || page.nextCursor.updatedAtMs !== page.items.at(-1)!.updatedAtMs))) {
    throw new Error("证据列表身份或分页信息不匹配，已拒绝载入。请刷新当前项目。");
  }
  return page;
}
export function validateProjectEvidenceDetail(detail: ProjectEvidenceDetail, item: ProjectEvidenceItem, projectId: string) {
  if (item.anchorState !== "stored" || detail.projectId !== projectId || item.projectId !== projectId
    || detail.id !== item.id || detail.paperId !== item.paperId || detail.documentVersionId !== item.documentVersionId
    || detail.documentSha256 !== item.documentSha256 || detail.anchor.documentVersionId !== detail.documentVersionId
    || detail.anchor.documentSha256 !== detail.documentSha256 || detail.anchor.pageIndex !== item.pageIndex) {
    throw new Error("证据身份或精确版本不匹配，请刷新后重试；不会替换原文。");
  }
  return structuredClone(detail);
}
/** A saved record is not evidence read in this model turn. Only prepare the existing exact scope. */
export async function prepareSavedEvidenceScope(detail: ProjectEvidenceDetail, target: ProjectEvidenceTarget,
  reader: DocumentReaderService, signal: AbortSignal, isCurrent: () => boolean): Promise<SideraReadingContextScope | null> {
  const frozen = structuredClone(detail);
  if (frozen.projectId !== target.projectId) throw new Error("证据不属于当前项目。");
  const document = { ...target, paperId: frozen.paperId, versionId: frozen.documentVersionId };
  const manifest = await reader.loadManifest(document, signal);
  if (!isCurrent()) return null;
  validateDocumentEvidenceTarget(document, manifest, manifest.pageCount, frozen.anchor);
  const page = await reader.loadPageText({ ...document, pageIndex: frozen.anchor.pageIndex }, signal);
  if (!isCurrent()) return null;
  const anchor = await validateDocumentEvidenceText(frozen.anchor, page);
  return isCurrent() ? { kind: "selected-anchor", paperId: frozen.paperId,
    documentVersionId: frozen.documentVersionId, pageIndex: anchor.pageIndex, anchor } : null;
}

export function projectEvidenceError(error: unknown, fallback: string) {
  const value = error instanceof Error ? error.message : String(error);
  if (value.includes("SIDERA_PROJECT_EVIDENCE_NOT_FOUND")) return "该证据已不可用，请刷新列表。";
  if (value.includes("SIDERA_DOCUMENT_EVIDENCE_ANCHOR_CORRUPT")) return "证据锚点损坏，无法打开；其他证据仍可使用。";
  if (/not found|unknown command/i.test(value) && value.includes("sidera_project_saved_evidence")) {
    return "当前开发版后端尚未更新证据查询接口；需要完成获准的开发版更新后再验收。";
  }
  return error instanceof Error ? value : fallback;
}
