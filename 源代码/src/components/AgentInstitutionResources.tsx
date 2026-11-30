import { useEffect, useRef, useState } from "react";
import "./agentProjectEvidence.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { institutionEvidenceSnapshot, institutionOwnerMatches, type InstitutionAbstractEvidence,
  type InstitutionConversationScope } from "../lib/agentInstitution";
import { openSideraResearchResult, type SideraNormalizedCandidateDraft, type SideraResearchSearchSnapshot,
  type SideraResearchSearchState } from "../lib/sideraInstitution";

type Props = {
  scope: InstitutionConversationScope | null; active: boolean;
  evidence?: InstitutionAbstractEvidence | null; onClearEvidence: () => void;
  onUseSource: () => void; onShowConversation: () => void;
  onAcquire: (snapshot: SideraResearchSearchSnapshot, candidate: SideraNormalizedCandidateDraft, evidenceId?: string) => void;
};

/** A result browser, not a second search input or assistant. */
export function AgentInstitutionResources(props: Props) {
  const [state, setState] = useState<SideraResearchSearchState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState("");
  const scopeKey = JSON.stringify(props.scope);
  const currentScopeKey = useRef(scopeKey); currentScopeKey.current = scopeKey;
  const operation = useRef(0);
  useEffect(() => { operation.current++; setBusy(""); setError(""); }, [scopeKey, props.active, props.evidence?.id]);
  useEffect(() => {
    setState(null); setSelected(""); setError(""); setBusy("");
    if (!props.scope || !props.active) return;
    const scope = props.scope;
    let alive = true; let receivedLive = false; let unlisten: (() => void) | undefined;
    void listen<SideraResearchSearchState>("sidera-research-search", ({ payload }) => {
      if (alive && institutionOwnerMatches(payload.owner, scope)) { receivedLive = true; setState(payload); }
    }).then(async (off) => {
      if (!alive) { off(); return; }
      unlisten = off;
      const next = await invoke<SideraResearchSearchState>("sidera_agent_institution_snapshot", { input: scope });
      if (alive && !receivedLive) setState(next);
    }).catch((reason) => { if (alive) setError(String(reason)); });
    return () => { alive = false; unlisten?.(); };
  }, [scopeKey, props.active]);

  const historical = props.evidence;
  const failure = historical || state?.activeAttempt ? null : state?.lastFailure;
  const snapshot = historical ? institutionEvidenceSnapshot(historical) : state?.activeAttempt ?? state?.displayedSnapshot ?? state?.lastFailure?.terminalSnapshot;
  const openRecord = async (candidate: SideraNormalizedCandidateDraft) => {
    if (!props.scope || !snapshot) return;
    const frozenScope = props.scope; const frozenKey = scopeKey; const nonce = ++operation.current;
    setBusy(candidate.id); setError("");
    try {
      await openSideraResearchResult({ candidateId: candidate.id, searchId: snapshot.taskId,
        owner: frozenScope, evidenceId: historical?.id, target: "record" });
      // Opening is only navigation, not verification of paper identity/access.
    } catch (reason) { if (frozenKey === currentScopeKey.current && nonce === operation.current) setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { if (frozenKey === currentScopeKey.current && nonce === operation.current) setBusy(""); }
  };
  return <section className="agent-project-evidence" aria-label="武大在线摘要资源">
    <header><h2>武大在线资源 · 题录／摘要</h2>
      <p>使用主对话输入问题。这里查看检索候选与摘要，不自动导入或下载全文。</p>
      <div className="agent-project-evidence__actions">
        <button onClick={props.onUseSource}>用于下一轮问题</button>
        <button onClick={props.onShowConversation}>返回对话</button>
        {historical && <button onClick={props.onClearEvidence}>返回本次检索</button>}
      </div>
    </header>
    <div className="agent-project-evidence__list">
    {historical && <p role="status">历史引用摘要 · 采集于 {new Date(historical.capturedAtMs).toLocaleString()}；不是刚刚重新检索，不代表全文。</p>}
    {error && <p role="alert">{error}</p>}
    {failure && <p role={failure.status === "failed" ? "alert" : "status"}>{failure.message}；此前结果保留，不会自动重新发送。</p>}
    {snapshot ? <>
      <p role="status">{snapshot.message} · {snapshot.candidates.length} 条候选 · 已扫描 {snapshot.truth.pagesScanned} 页
        {snapshot.status === "partial" ? " · 部分结果" : ""}
        {snapshot.status === "awaiting-user-auth" ? " · 请在官方窗口手动登录，随后继续同一任务；无需重新发送。" : ""}</p>
      {snapshot.status === "partial" && snapshot.sourceReports?.filter((report) => report.message !== snapshot.message && report.status !== "complete")
        .map((report) => <p className="agent-project-evidence__note" key={report.sourceId}>{report.message}</p>)}
      {snapshot.candidates.map((candidate) => <article key={candidate.id}>
        <h3>{candidate.title}</h3>
        <p className="agent-project-evidence__source">{candidate.authors.join("; ")} · {candidate.year ?? "年份未提供"} · {candidate.sourceDatabase}</p>
        {candidate.doi && <p>DOI {candidate.doi}</p>}
        <p>{candidate.abstractText?.trim() ? "摘要可查看；未读取全文" : "仅题录：来源未提供摘要，不能作为摘要研究结论的证据"}</p>
        <div className="agent-project-evidence__actions">
        <button aria-expanded={selected === candidate.id || Boolean(historical)} onClick={() => setSelected(selected === candidate.id ? "" : candidate.id)}>查看摘要</button>
        <button disabled={Boolean(busy) || !props.scope} onClick={() => void openRecord(candidate)}>核对原始记录</button>
        <button disabled={Boolean(busy) || !candidate.detailLocator || !props.scope}
          onClick={() => props.onAcquire(snapshot, candidate, historical?.id)}>获取单篇全文</button>
        </div>
        {!candidate.detailLocator && <p>原始记录暂无法定位，摘要仍可查看。</p>}
        {(selected === candidate.id || historical) && <p style={{ whiteSpace: "pre-wrap" }}>{candidate.abstractText || "未提供摘要。"}</p>}
      </article>)}
    </> : <p>选择武大在线范围后，在主输入框手动发送检索问题。已有登录可由同一机构浏览器复用。</p>}
    </div>
  </section>;
}
