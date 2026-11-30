import type { DocumentEvidenceAnchor, DocumentPageRect, DocumentPageText, DocumentReaderManifest,
  DocumentReaderTarget, SideraReadingContextScope } from "./documentReaderContract.ts";
import type { AgentReadingAction } from "./agentReadingActions.ts";

async function hashText(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isNormalizedEvidenceRect(rect: DocumentPageRect, allowEmpty = false) {
  return [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
    && rect.x >= 0 && rect.y >= 0
    && (allowEmpty ? rect.width >= 0 && rect.height >= 0 : rect.width > 0 && rect.height > 0)
    && rect.x + rect.width <= 1.001 && rect.y + rect.height <= 1.001;
}

/** Old answers can contain PDF.js spacing items with zero drawable area.
 * Repair only the exact stored span geometry; never guess a box for real text. */
function withoutVerifiedEmptySpacingRects(anchor: DocumentEvidenceAnchor, page: DocumentPageText) {
  if (anchor.rects.every((rect) => isNormalizedEvidenceRect(rect))) return anchor.rects;
  const spans = page.spans?.filter((span) => span.startOffsetUtf16 < anchor.endOffsetUtf16
    && span.endOffsetUtf16 > anchor.startOffsetUtf16 && span.endOffsetUtf16 > span.startOffsetUtf16);
  if (!spans || spans.length !== anchor.rects.length) return anchor.rects;
  const canonical: { rect: DocumentPageRect; spacingOnly: boolean }[] = [];
  for (const span of spans) {
    if (!Number.isInteger(span.startOffsetUtf16) || !Number.isInteger(span.endOffsetUtf16)
      || span.startOffsetUtf16 < 0 || span.endOffsetUtf16 > page.text.length
      || page.text.slice(span.startOffsetUtf16, span.endOffsetUtf16) !== span.text) return anchor.rects;
    const start = Math.max(span.startOffsetUtf16, anchor.startOffsetUtf16);
    const end = Math.min(span.endOffsetUtf16, anchor.endOffsetUtf16);
    const length = span.endOffsetUtf16 - span.startOffsetUtf16;
    canonical.push({
      rect: { x: span.x + span.width * ((start - span.startOffsetUtf16) / length), y: span.y,
        width: span.width * ((end - start) / length), height: span.height },
      spacingOnly: !page.text.slice(start, end).trim(),
    });
  }
  const fields = ["x", "y", "width", "height"] as const;
  if (!canonical.every(({ rect }, index) => fields.every((field) => Number.isFinite(rect[field])
    && Number.isFinite(anchor.rects[index][field])
    && Math.abs(rect[field] - anchor.rects[index][field]) <= 1e-12))) return anchor.rects;
  return anchor.rects.filter((rect, index) => !(canonical[index].spacingOnly
    && isNormalizedEvidenceRect(rect, true) && (rect.width === 0 || rect.height === 0)));
}

export async function validateDocumentEvidenceText(anchor: DocumentEvidenceAnchor, text: DocumentPageText) {
  if (text.documentVersionId !== anchor.documentVersionId || text.documentSha256 !== anchor.documentSha256
    || text.pageIndex !== anchor.pageIndex || text.sourceKind !== anchor.sourceKind) {
    throw new Error("引用的文档、页面或文字来源不匹配，未显示高亮。请核对原版本和文字来源后重试。");
  }
  if (!Number.isInteger(anchor.startOffsetUtf16) || !Number.isInteger(anchor.endOffsetUtf16)
    || anchor.startOffsetUtf16 < 0 || anchor.endOffsetUtf16 <= anchor.startOffsetUtf16
    || anchor.endOffsetUtf16 > text.text.length || !anchor.quote.trim()
    || text.text.slice(anchor.startOffsetUtf16, anchor.endOffsetUtf16) !== anchor.quote
    || await hashText(anchor.quote) !== anchor.quoteSha256) {
    throw new Error("引用原文已失效或无法准确定位，未显示高亮。不会猜测或替换原文位置。");
  }
  const rects = withoutVerifiedEmptySpacingRects(anchor, text);
  if (!rects.length || rects.some((rect) => !isNormalizedEvidenceRect(rect))) {
    throw new Error("引用位置坐标无效，未显示高亮。");
  }
  return structuredClone({ ...anchor, rects });
}

export type DocumentEvidencePresentation = {
  anchor: DocumentEvidenceAnchor; rects: DocumentPageRect[]; focusRect: DocumentPageRect; note?: string;
};

/** Presentation only: never shorten the saved/read quote or produce a new evidence identity.
 * A summary is untrusted navigation data, not authority to find text outside this anchor. */
export function documentEvidencePresentation(anchor: DocumentEvidenceAnchor, page: DocumentPageText,
  citationSummary?: string): DocumentEvidencePresentation {
  const complete = { anchor, rects: anchor.rects, focusRect: anchor.rects[0] };
  if (!citationSummary || !/(出版|发表|刊载|卷号|页码|页眉|页脚|publication|bibliograph|journal metadata)/iu.test(citationSummary)) return complete;
  if (page.documentVersionId !== anchor.documentVersionId || page.documentSha256 !== anchor.documentSha256
    || page.pageIndex !== anchor.pageIndex || page.sourceKind !== anchor.sourceKind
    || page.text.slice(anchor.startOffsetUtf16, anchor.endOffsetUtf16) !== anchor.quote) return complete;
  const entries = [];
  for (const span of page.spans ?? []) {
    const start = Math.max(span.startOffsetUtf16, anchor.startOffsetUtf16);
    const end = Math.min(span.endOffsetUtf16, anchor.endOffsetUtf16);
    if (end <= start) continue;
    if (!Number.isInteger(span.startOffsetUtf16) || !Number.isInteger(span.endOffsetUtf16)
      || span.startOffsetUtf16 < 0 || span.endOffsetUtf16 > page.text.length
      || page.text.slice(span.startOffsetUtf16, span.endOffsetUtf16) !== span.text) return complete;
    const length = span.endOffsetUtf16 - span.startOffsetUtf16;
    const text = page.text.slice(start, end);
    const rect = { x: span.x + span.width * ((start - span.startOffsetUtf16) / length), y: span.y,
      width: span.width * ((end - start) / length), height: span.height };
    if (!text.trim() && isNormalizedEvidenceRect(rect, true) && (rect.width === 0 || rect.height === 0)) continue;
    if (!isNormalizedEvidenceRect(rect)) return complete;
    entries.push({ text, rect, start, end });
  }
  const fields = ["x", "y", "width", "height"] as const;
  if (entries.length !== anchor.rects.length || !entries.every(({ rect }, index) => fields.every((field) =>
    Math.abs(rect[field] - anchor.rects[index][field]) <= 1e-12))) return complete;
  const groups: { region: "header" | "body" | "footer"; text: string; rects: DocumentPageRect[]; endOffset: number }[] = [];
  for (const { text, rect, start, end } of entries) {
    const center = rect.y + rect.height / 2;
    const region = center < 0.08 ? "header" : center > 0.94 ? "footer" : "body";
    const previous = groups.at(-1);
    const last = previous?.rects.at(-1);
    if (!previous || previous.region !== region || (region !== "body" && last
      && Math.abs(rect.y - last.y) > Math.max(0.006, Math.max(rect.height, last.height) * 0.75))) {
      groups.push({ region, text, rects: [rect], endOffset: end });
    } else {
      // Empty PDF.js spacing has no box, but it still separates words in the
      // verified quote (for example "REVIEW INSIGHT"). Keep it for matching.
      previous.text += page.text.slice(previous.endOffset, start) + text;
      previous.rects.push(rect); previous.endOffset = end;
    }
  }
  // Require one verified publication line, not just a year or a low rectangle.
  const publications = groups.filter((group) => {
    const compact = group.text.replace(/\s/gu, "").toLowerCase();
    return group.region === "footer" && /(?:18|19|20)\d{2}/u.test(compact)
      && /(vol(?:ume)?|卷)/u.test(compact) && !/(©|copyright|allrightsreserved)/u.test(compact);
  });
  if (publications.length !== 1) return complete;
  const primary = publications[0];
  const summary = citationSummary.toLowerCase();
  const headers = groups.filter((group) => {
    const words = group.text.match(/[a-z]{3,}/giu);
    return group.region === "header" && words?.length
      && words.every((word) => new RegExp(`\\b${word.toLowerCase()}\\b`, "u").test(summary));
  });
  const rects = [primary, ...headers].flatMap((group) => group.rects);
  return { anchor, rects, focusRect: primary.rects[0],
    note: rects.length < anchor.rects.length
      ? "此旧引用还包含图中标签等其他位置；当前仅高亮出版信息，完整引用原文保留。" : undefined };
}

export function validateDocumentEvidenceTarget(target: DocumentReaderTarget, manifest: DocumentReaderManifest,
  pageCount: number, anchor: DocumentEvidenceAnchor) {
  if (manifest.paperId !== target.paperId || manifest.projectId !== target.projectId
    || manifest.documentVersionId !== anchor.documentVersionId) throw new Error("引用论文或精确文档版本不匹配。");
  const version = manifest.versions.find((item) => item.id === anchor.documentVersionId);
  if (!version || version.sha256 !== anchor.documentSha256) throw new Error("引用版本缺失或文件指纹不匹配，不会自动替换版本。");
  if (!Number.isInteger(anchor.pageIndex) || anchor.pageIndex < 0 || anchor.pageIndex >= pageCount) {
    throw new Error("引用页码超出当前文档，未执行定位。");
  }
}

/** Keep the current page visible while just the requested cold page is painted. */
export function waitForDocumentEvidencePage(viewport: HTMLElement | null, pageNumber: number,
  signal: AbortSignal): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException("已取消", "AbortError")); return; }
    const page = viewport?.querySelector<HTMLElement>(`[data-reader-page="${pageNumber}"]`);
    if (!page) { reject(new Error("引用页面尚未就绪，请重试同一引用。")); return; }
    let observer: MutationObserver | undefined;
    const cleanup = () => { observer?.disconnect(); signal.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(new DOMException("已取消", "AbortError")); };
    const check = () => {
      if (signal.aborted) { abort(); return true; }
      if (page.dataset.readerPaintState === "ready") { cleanup(); resolve(page); return true; }
      if (page.dataset.readerPaintState === "failed") {
        cleanup(); reject(new Error("引用页面渲染失败，请重试当前文档。")); return true;
      }
      return false;
    };
    if (check()) return;
    if (typeof MutationObserver === "undefined") {
      reject(new Error("当前阅读环境无法等待页面就绪，请重试当前文档。")); return;
    }
    observer = new MutationObserver(check);
    observer.observe(page, { attributes: true, attributeFilter: ["data-reader-paint-state"] });
    signal.addEventListener("abort", abort, { once: true });
    check();
  });
}

/** No animated detour via the saved page: position the verified quote in one commit. */
export function scrollReaderViewportToEvidence(viewport: HTMLElement, anchor: DocumentEvidenceAnchor,
  focusRect: DocumentPageRect = anchor.rects[0]) {
  const page = viewport.querySelector<HTMLElement>(`[data-reader-page="${anchor.pageIndex + 1}"]`);
  if (!page) throw new Error("引用页面尚未就绪，请重试同一引用。");
  const frame = viewport.getBoundingClientRect();
  const bounds = page.getBoundingClientRect();
  const first = focusRect;
  const quoteLeft = viewport.scrollLeft + bounds.left - frame.left + first.x * bounds.width;
  const quoteRight = quoteLeft + first.width * bounds.width;
  let left = viewport.scrollLeft;
  if (quoteLeft < left + 16 || quoteRight > left + viewport.clientWidth - 16) left = Math.max(0, quoteLeft - 16);
  viewport.scrollTo({
    top: Math.max(0, viewport.scrollTop + bounds.top - frame.top + first.y * bounds.height
      - Math.min(48, viewport.clientHeight * 0.15)),
    left, behavior: "auto",
  });
}

/** Freeze the clicked page/selection; late results are fenced by the caller's version and request epoch. */
export async function resolveDocumentReadingAction(action: AgentReadingAction, scope: SideraReadingContextScope,
  loadPageText: (pageIndex: number) => Promise<DocumentPageText>, isCurrent: () => boolean) {
  const frozen = structuredClone(scope);
  if (!Number.isInteger(frozen.pageIndex) || frozen.pageIndex! < 0
    || frozen.kind !== (action === "summarize-page" ? "current-page" : "selected-anchor")) {
    throw new Error("阅读操作范围无效。");
  }
  const page = await loadPageText(frozen.pageIndex!);
  if (!isCurrent()) return null;
  if (page.documentVersionId !== frozen.documentVersionId || page.pageIndex !== frozen.pageIndex || !page.text.trim()) {
    throw new Error("当前页没有可用文字，不能准备阅读问题。可使用已有手动解析或 OCR 入口。");
  }
  if (action !== "summarize-page") {
    if (!frozen.anchor) throw new Error("请选择可准确定位的原文。");
    frozen.anchor = await validateDocumentEvidenceText(frozen.anchor, page);
  }
  return isCurrent() ? frozen : null;
}

export async function withDocumentReadingDeadline<T>(load: (signal: AbortSignal) => Promise<T>,
  controller: AbortController, timeoutMs = 60_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        if (controller.signal.aborted) throw new DOMException("已取消", "AbortError");
        return load(controller.signal);
      }),
      new Promise<never>((_, reject) => {
        abort = () => reject(new DOMException("已取消", "AbortError"));
        controller.signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(() => {
          reject(new Error("文档读取或引用校验超时，请重试当前目标。"));
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (abort) controller.signal.removeEventListener("abort", abort);
  }
}
