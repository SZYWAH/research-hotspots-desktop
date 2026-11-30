import { useEffect, useRef, useState } from "react";
import type { AgentReadingOrigin } from "../lib/agentReadingActions";
import { attachInstitutionDownloadToPaper, cancelInstitutionDownloadPreparation, prepareInstitutionDownload,
  type PreparedInstitutionDocument, type SideraDocumentVersionKind } from "../lib/desktop";
import type { StagedPdfValidation } from "../lib/documentPdfJsAdapter";
import { listSideraInstitutionDownloads, listenSideraInstitutionDownloads, openSideraInstitutionDownload,
  type SideraInstitutionDownloadRecord } from "../lib/sideraInstitution";
import { matchingSinglePaperDownloads, singlePaperAcquisitionCurrent, singlePaperPdfIdentityConflict,
  singlePaperVersionId, boundedAcquisitionOperation, type SinglePaperAcquisition } from "../lib/singlePaperAcquisition";

export type InstitutionSinglePaperAcquisitionProps = {
  intent: SinglePaperAcquisition;
  origin: AgentReadingOrigin;
  validatePdf: (contentUri: string, byteSize: number, signal?: AbortSignal) => Promise<StagedPdfValidation>;
  onChange: (intent: SinglePaperAcquisition) => void;
  onOpenSource: () => Promise<void>;
  onRead: (paperId: string, versionId: string, title: string) => void;
};

const phaseLabels: Record<SinglePaperAcquisition["phase"], string> = {
  "preparing-review": "待审查", review: "待审查", download: "待下载", verification: "待核对",
  attaching: "正在关联", attached: "已关联", failed: "失败", cancelled: "取消",
};

export function InstitutionSinglePaperAcquisition({ intent, origin, validatePdf, onChange, onOpenSource, onRead }:
  InstitutionSinglePaperAcquisitionProps) {
  const [downloads, setDownloads] = useState<SideraInstitutionDownloadRecord[]>([]);
  const [selectedId, setSelectedId] = useState(""); // Never select the newest file implicitly.
  const [prepared, setPrepared] = useState<PreparedInstitutionDocument | null>(null);
  const [fileOpened, setFileOpened] = useState(false);
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [versionKind, setVersionKind] = useState<SideraDocumentVersionKind>("unknown");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [diagnostic, setDiagnostic] = useState("");
  const current = useRef({ intent, origin });
  current.current = { intent, origin };
  const validationId = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const operation = useRef(0);
  const mounted = useRef(true);
  const canApply = (nonce: number, revision: number) => mounted.current && operation.current === revision
    && current.current.intent.nonce === nonce && singlePaperAcquisitionCurrent(current.current.intent, current.current.origin);
  const change = (phase: SinglePaperAcquisition["phase"], message: string) => {
    if (mounted.current && singlePaperAcquisitionCurrent(current.current.intent, current.current.origin))
      onChange({ ...current.current.intent, phase, message });
  };
  function releasePreparation() {
    operation.current++;
    busyRef.current = false;
    controller.current?.abort();
    controller.current = null;
    const id = validationId.current;
    validationId.current = null;
    if (id) void cancelInstitutionDownloadPreparation(id).catch(() => undefined);
  }
  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listSideraInstitutionDownloads().then((rows) => { if (!disposed) setDownloads(rows); })
      .catch(() => { if (!disposed) setDiagnostic("下载记录暂无法载入，可手动刷新；题录仍保留。"); });
    void listenSideraInstitutionDownloads((record) => {
      if (!disposed) setDownloads((rows) => [record, ...rows.filter((row) => row.id !== record.id)]);
    }).then((stop) => { if (disposed) stop(); else unlisten = stop; }).catch(() => undefined);
    return () => { disposed = true; mounted.current = false; unlisten?.(); releasePreparation(); };
  }, []);

  const matches = matchingSinglePaperDownloads(intent, downloads);
  const selected = matches.find((row) => row.id === selectedId);
  const active = singlePaperAcquisitionCurrent(intent, origin);
  const available = active && Boolean(intent.paperId && intent.sourceRecordId)
    && !["attached", "attaching"].includes(intent.phase);

  async function refreshDownloads() {
    const nonce = intent.nonce;
    try {
      const rows = await listSideraInstitutionDownloads();
      if (mounted.current && current.current.intent.nonce === nonce && singlePaperAcquisitionCurrent(current.current.intent, current.current.origin)) {
        setDownloads(rows); setDiagnostic("");
      }
    } catch { if (mounted.current) setDiagnostic("下载记录刷新失败，请重试同一目标。"); }
  }

  async function openOfficialSource() {
    if (!available || busyRef.current) return;
    const nonce = intent.nonce, revision = ++operation.current;
    busyRef.current = true;
    setBusy(true);
    try {
      await boundedAcquisitionOperation(onOpenSource());
      if (canApply(nonce, revision)) change("download", "官网已打开，尚未确认全文权限。请手动下载，再选择本次来源对应的文件。");
    } catch (error) {
      if (canApply(nonce, revision)) change("failed", `官网定位失败：${error instanceof Error ? error.message : String(error)}。题录及摘要仍保留，不自动跳转其他站点。`);
    } finally { if (canApply(nonce, revision)) { busyRef.current = false; setBusy(false); } }
  }

  async function checkSelectedFile() {
    if (!available || busyRef.current || !selected || selected.status !== "complete" || !intent.paperId || !intent.sourceRecordId) return;
    releasePreparation();
    const revision = operation.current, nonce = intent.nonce;
    const id = crypto.randomUUID();
    busyRef.current = true;
    const abort = new AbortController();
    validationId.current = id; controller.current = abort;
    setPrepared(null); setIdentityConfirmed(false); setFileOpened(false); setBusy(true); setDiagnostic("");
    change("verification", "正在检查实际 PDF 内容、大小和 SHA-256；尚未关联论文。");
    try {
      const file = await boundedAcquisitionOperation(prepareInstitutionDownload({ databaseDir: intent.databaseDir, projectId: intent.projectId,
        paperId: intent.paperId, sourceRecordId: intent.sourceRecordId, downloadId: selected.id, validationId: id }), abort.signal);
      if (!canApply(nonce, revision)) return;
      const parsed = await boundedAcquisitionOperation(validatePdf(file.contentUri, file.byteSize, abort.signal), abort.signal, 30_000);
      if (!canApply(nonce, revision)) return;
      if (singlePaperPdfIdentityConflict(intent.doi, parsed.firstPageText)) throw new Error("PDF 首页 DOI 与所选题录矛盾，拒绝关联；请重新核对文件。");
      await boundedAcquisitionOperation(openSideraInstitutionDownload(selected.id), abort.signal);
      if (!canApply(nonce, revision)) return;
      setPrepared(file); setFileOpened(true);
      setDiagnostic(`PDF 结构可读：${parsed.pageCount} 页。${parsed.firstPageText.trim() ? "" : "未检测到可用文字；不会自动 OCR，后续选段提问可能不可用。"}`);
      change("verification", "已打开暂存文件。请核对题名、DOI、作者及版本后勾选确认；来源一致不等于文件身份已核对。");
    } catch (error) {
      if (canApply(nonce, revision)) {
        abort.abort();
        change("failed", `文件核对失败：${error instanceof Error ? error.message : String(error)}。题录和暂存下载均保留。`);
        validationId.current = null;
        void cancelInstitutionDownloadPreparation(id).catch(() => undefined);
      }
    } finally { if (canApply(nonce, revision)) { busyRef.current = false; setBusy(false); } }
  }

  async function confirmAssociation() {
    if (!available || busyRef.current || !prepared || !selected || !identityConfirmed || !fileOpened
      || !intent.paperId || !intent.sourceRecordId || prepared.validationId !== validationId.current) return;
    const nonce = intent.nonce, revision = ++operation.current;
    busyRef.current = true;
    setBusy(true); change("attaching", "正在关联已核对的精确文件；停止后不会自动重试。");
    try {
      const snapshot = await boundedAcquisitionOperation(attachInstitutionDownloadToPaper({ databaseDir: intent.databaseDir, projectId: intent.projectId,
        paperId: intent.paperId, sourceRecordId: intent.sourceRecordId, downloadId: selected.id,
        validationId: prepared.validationId, versionKind }), controller.current?.signal);
      if (!canApply(nonce, revision)) return;
      const versionId = singlePaperVersionId(snapshot, intent, prepared.sha256);
      validationId.current = null;
      onChange({ ...current.current.intent, phase: "attached", versionId, message: "全文已关联到这篇论文的精确文档版本。阅读及提问均需你主动打开和发送。" });
    } catch (error) {
      if (canApply(nonce, revision)) {
        change("failed", `关联失败：${error instanceof Error ? error.message : String(error)}。已确认题录仍保留，请核对后手动重试。`);
        void cancelInstitutionDownloadPreparation(prepared.validationId).catch(() => undefined);
        setPrepared(null); setIdentityConfirmed(false);
      }
    } finally { if (canApply(nonce, revision)) { busyRef.current = false; setBusy(false); } }
  }

  function cancel() {
    releasePreparation(); setBusy(false); setPrepared(null); setIdentityConfirmed(false);
    onChange({ ...intent, phase: "cancelled", message: "本次准备已取消。已确认题录和下载记录保留，不自动补跑。" });
  }

  return <section className="panel institution-single-acquisition" aria-label="单篇全文获取" data-acquisition-phase={intent.phase}>
    <div className="institution-single-acquisition__heading"><strong>单篇全文 · {phaseLabels[intent.phase]}</strong>
      {active && <button type="button" onClick={cancel}>取消本次准备{busy ? "／停止" : ""}</button>}</div>
    <p>{intent.title}{intent.doi ? ` · DOI ${intent.doi}` : ""}</p>
    <p role="status">{intent.message}</p>
    {available && <>
      <div className="button-row"><button type="button" disabled={busy} onClick={() => void openOfficialSource()}>打开官方来源</button>
        <button type="button" disabled={busy} onClick={() => void refreshDownloads()}>刷新匹配下载</button></div>
      <label>本次来源的下载（必须手动选择）<select aria-label="选择本篇下载" value={selectedId} disabled={busy} onChange={(event) => {
        releasePreparation(); setSelectedId(event.target.value); setPrepared(null); setIdentityConfirmed(false); setFileOpened(false); setDiagnostic("");
      }}><option value="">请选择文件，不自动使用最新下载</option>{matches.map((row) => <option key={row.id} value={row.id}>
          {row.fileName} · {row.status} · {row.sizeBytes ? `${(row.sizeBytes / 1024 / 1024).toFixed(1)} MiB` : "大小待确认"}</option>)}</select></label>
      {!matches.length && <p>尚无来源明确匹配的下载；其他来源文件不会自动关联。请先在本次打开的官网手动下载。</p>}
      <div className="button-row"><button type="button" disabled={busy || selected?.status !== "complete"} onClick={() => void checkSelectedFile()}>打开暂存文件核对</button>
        <label>文件版本<select aria-label="文件版本" value={versionKind} disabled={busy} onChange={(event) => {
          setVersionKind(event.target.value as SideraDocumentVersionKind); setIdentityConfirmed(false);
        }}><option value="unknown">未注明（含预印本）</option><option value="publisher-version">出版版</option><option value="author-manuscript">作者稿</option><option value="scan">扫描版</option></select></label></div>
      <label><input type="checkbox" checked={identityConfirmed} disabled={!prepared || !fileOpened || busy} onChange={(event) => setIdentityConfirmed(event.target.checked)} />
        我已打开 PDF，核对题名、{intent.doi ? "DOI、" : ""}作者（{intent.authors.join("；") || "请与官网作者名单核对"}）和文件版本，未发现身份矛盾</label>
      {diagnostic && <p role="status">{diagnostic}</p>}
      <button type="button" disabled={busy || !identityConfirmed || !prepared || !fileOpened} onClick={() => void confirmAssociation()}>确认关联此 PDF</button>
    </>}
    {active && intent.phase === "attached" && intent.paperId && intent.versionId && <button type="button"
      onClick={() => { if (singlePaperAcquisitionCurrent(current.current.intent, current.current.origin)) onRead(intent.paperId!, intent.versionId!, intent.title); }}>在阅读工具打开</button>}
  </section>;
}
