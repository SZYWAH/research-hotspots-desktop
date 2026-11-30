import type { DocumentParseSnapshot, DocumentReaderManifest, DocumentReaderService,
  DocumentReaderTarget } from "./documentReaderContract";
import { withNativeTextPreparationDeadline } from "./documentParseQueue";

export type NativeTextPreparationState = {
  state: "idle" | "preparing" | "ready" | "no-text" | "failed" | "cancelled";
  message?: string;
  progress?: DocumentParseSnapshot;
};

/** Text metadata is not a new PDF render session. Include the immutable file fence. */
export function documentRenderIdentity(target: DocumentReaderTarget, manifest?: DocumentReaderManifest) {
  if (!manifest) return "";
  const version = manifest.versions.find((item) => item.id === manifest.documentVersionId);
  return JSON.stringify([target.databaseDir ?? "", target.projectId, target.paperId,
    manifest.documentVersionId, version?.sha256, manifest.contentUri]);
}

export function nativeTextPreparationError(error: unknown) {
  const code = error instanceof Error ? error.message : String(error);
  if (code === "SIDERA_DOCUMENT_NATIVE_TEXT_PREPARATION_TIMEOUT") return "文字准备超过 60 秒（含排队），已停止本次等待。可以手动重试。";
  if (code === "SIDERA_DOCUMENT_PARSE_FILE_TOO_LARGE") return "PDF 超过 50MiB，无法准备阅读文字。";
  if (code === "SIDERA_DOCUMENT_PARSE_PAGE_LIMIT_EXCEEDED") return "PDF 超过 300 页，无法准备阅读文字。";
  return code || "文字准备失败，请手动重试。";
}

/** Each mounted reader owns a caller, not the shared extraction worker. */
export function createNativeTextPreparationOwner(input: {
  service: DocumentReaderService;
  target: DocumentReaderTarget & { versionId: string };
  manifest: DocumentReaderManifest;
  onState: (state: NativeTextPreparationState) => void;
  onPrepared: (manifest: DocumentReaderManifest, snapshot: DocumentParseSnapshot) => void;
}) {
  let controller: AbortController | undefined, sequence = 0, disposed = false;
  const expectedIdentity = documentRenderIdentity(input.target, input.manifest);
  const stop = () => {
    sequence += 1; controller?.abort(); controller = undefined;
    if (!disposed) input.onState({ state: "cancelled", message: "已取消本次文字准备；不会停止其他调用者的任务。" });
  };
  const start = (retry = false) => {
    if (disposed || controller) return;
    if (!retry && ["failed", "cancelled"].includes(input.manifest.parseState)) {
      input.onState({ state: input.manifest.parseState === "cancelled" ? "cancelled" : "failed",
        message: "此前文字准备失败或已取消，请手动重试。" });
      return;
    }
    const owned = new AbortController(), token = ++sequence;
    controller = owned;
    const isCurrent = () => !disposed && sequence === token && controller === owned && !owned.signal.aborted;
    input.onState({ state: "preparing", message: "正在准备 PDF 自带文字，不进行 OCR、向量索引或模型请求。" });
    void withNativeTextPreparationDeadline(async (signal) => {
      if (!input.service.prepareNativeText) throw new Error("当前阅读服务不支持原生文字准备。");
      const snapshot = await input.service.prepareNativeText({ ...input.target, retry }, signal, (progress) => {
        if (!signal.aborted && isCurrent()) input.onState({ state: "preparing", progress, message: progress.message });
      });
      if (snapshot.documentVersionId !== input.target.versionId) throw new Error("SIDERA_DOCUMENT_VERSION_IDENTITY_MISMATCH");
      if (snapshot.state !== "ready" && snapshot.state !== "needs-ocr") {
        throw new Error(snapshot.errorCode || "文字准备未完成，请手动重试。");
      }
      if (signal.aborted || !isCurrent()) return;
      const manifest = await input.service.loadManifest(input.target, signal);
      if (signal.aborted || !isCurrent()) return;
      if (documentRenderIdentity(input.target, manifest) !== expectedIdentity
        || manifest.projectId !== input.target.projectId || manifest.paperId !== input.target.paperId) {
        throw new Error("SIDERA_DOCUMENT_VERSION_IDENTITY_MISMATCH");
      }
      if (manifest.parseState !== "ready" && manifest.parseState !== "needs-ocr") {
        throw new Error("文字存储尚未就绪，请手动重试。");
      }
      input.onPrepared(manifest, snapshot);
      input.onState({ state: manifest.pages.some((page) => page.textAvailable) ? "ready" : "no-text",
        progress: snapshot, message: "仅准备原生文字；扫描页、空白页不会自动 OCR。" });
    }, owned.signal).catch((error: unknown) => {
      if (!isCurrent()) return;
      input.onState({ state: error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed",
        message: nativeTextPreparationError(error) });
    }).finally(() => { if (controller === owned) controller = undefined; });
  };
  return { start, stop, dispose() { disposed = true; stop(); } };
}
