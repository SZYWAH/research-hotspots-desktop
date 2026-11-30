import type { AgentReadingOrigin } from "./agentReadingActions";
import { readingOriginsEqual } from "./agentReadingActions";
import type { SideraImportCommitResult, SideraImportReviewBatch } from "./desktop";
import type { SideraInstitutionDownloadRecord } from "./sideraInstitution";
import type { SideraNormalizedCandidateDraft, SideraResearchSearchSnapshot } from "./sideraInstitution";

export type SinglePaperAcquisition = {
  nonce: number;
  origin: AgentReadingOrigin;
  databaseDir: string;
  projectId: string;
  searchId: string;
  generation: number;
  candidateId: string;
  title: string;
  authors: string[];
  doi?: string | null;
  phase: "preparing-review" | "review" | "download" | "verification" | "attaching" | "attached" | "failed" | "cancelled";
  message: string;
  batchId?: string;
  reviewCandidateId?: string;
  paperId?: string;
  sourceRecordId?: string;
  versionId?: string;
  institutionOwner?: import("./agentInstitution.ts").InstitutionConversationScope;
  institutionEvidenceId?: string;
};

export function createSinglePaperAcquisition(origin: AgentReadingOrigin, databaseDir: string, projectId: string,
  snapshot: SideraResearchSearchSnapshot, candidate: SideraNormalizedCandidateDraft, nonce: number): SinglePaperAcquisition {
  if (!databaseDir.trim() || !projectId || !snapshot.candidates.some((row) => row.id === candidate.id)
    || !candidate.detailLocator) throw new Error("原始记录暂无法定位，摘要仍可查看；本次不猜测全文入口。");
  // Freeze navigation identity, not the mutable displayed search collection.
  return { nonce, origin: { ...origin }, databaseDir, projectId, searchId: snapshot.taskId,
    generation: snapshot.epoch, candidateId: candidate.id, title: candidate.title,
    authors: [...candidate.authors], doi: candidate.doi, phase: "preparing-review", message: "正在准备单篇审查，尚未提交题录。" };
}

export function singlePaperAcquisitionCurrent(intent: SinglePaperAcquisition, origin: AgentReadingOrigin) {
  return readingOriginsEqual(intent.origin, origin) && intent.phase !== "cancelled";
}

export function singlePaperReviewReady(intent: SinglePaperAcquisition, batch: SideraImportReviewBatch): SinglePaperAcquisition {
  if (batch.projectId !== intent.projectId || batch.candidates.length !== 1)
    throw new Error("单篇审查身份不一致，请取消后重新选择候选。");
  return { ...intent, batchId: batch.id, reviewCandidateId: batch.candidates[0].id, phase: "review",
    message: "待审查：请核对题录及身份，明确选择新增、合并或跳过，再手动提交到隔离开发库。" };
}

export function singlePaperReviewCommitted(intent: SinglePaperAcquisition, result: SideraImportCommitResult): SinglePaperAcquisition {
  if (intent.phase !== "review" || result.status !== "committed" || result.batchId !== intent.batchId
    || result.projectId !== intent.projectId || result.items.length !== 1
    || result.items[0].candidateId !== intent.reviewCandidateId) throw new Error("提交结果与单篇准备不一致，不能继续关联全文。");
  const item = result.items[0];
  if (!item.paperId || !item.sourceRecordId) return { ...intent, phase: "cancelled", message: "本篇已跳过，本次全文准备结束。" };
  return { ...intent, paperId: item.paperId, sourceRecordId: item.sourceRecordId, phase: "download",
    message: "题录已确认。请打开官网，由你手动核对权限并下载 PDF；打开网页不代表全文可用。" };
}

export function matchingSinglePaperDownloads(intent: SinglePaperAcquisition, rows: SideraInstitutionDownloadRecord[]) {
  if (!intent.paperId || !intent.sourceRecordId) return [];
  return rows.filter((row) => row.provenance.institutionId === "whu"
    && (row.provenance.resultId === intent.sourceRecordId || row.provenance.resultId === intent.candidateId))
    .sort((a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id));
}

export function singlePaperVersionId(snapshot: { paperId: string; projectId: string; versions: Array<{ id: string; sha256: string }> },
  intent: SinglePaperAcquisition, sha256: string) {
  if (snapshot.projectId !== intent.projectId || snapshot.paperId !== intent.paperId)
    throw new Error("全文关联返回了错误的论文身份。");
  const versions = snapshot.versions.filter((row) => row.sha256 === sha256);
  if (versions.length !== 1) throw new Error("无法确认本次精确文档版本，请在文档列表核对。");
  return versions[0].id;
}

export function singlePaperPdfIdentityConflict(expectedDoi: string | null | undefined, text: string): boolean {
  const normalize = (value: string) => value.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/[.,;:)]+$/, "").toLowerCase();
  if (!expectedDoi) return false;
  const found = new Set((text.match(/10\.\d{4,9}\/[^\s<>"']+/gi) ?? []).map(normalize));
  // Multiple DOI mentions are ambiguous (e.g. references), never proof of identity.
  return found.size === 1 && !found.has(normalize(expectedDoi));
}

export async function boundedAcquisitionOperation<T>(work: Promise<T>, signal?: AbortSignal, timeoutMs = 60_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectFence!: (error: Error) => void;
  const fence = new Promise<never>((_, reject) => { rejectFence = reject; });
  const abort = () => rejectFence(new DOMException("本次全文准备已取消", "AbortError"));
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  timer = setTimeout(() => rejectFence(new Error("SIDERA_DOCUMENT_ACQUISITION_TIMEOUT")), timeoutMs);
  try { return await Promise.race([work, fence]); }
  finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}
