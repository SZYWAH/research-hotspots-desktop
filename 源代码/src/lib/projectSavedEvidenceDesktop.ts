import { invoke } from "@tauri-apps/api/core";
import { getPapersByIds } from "./desktop";
import type { ProjectEvidenceDetail, ProjectEvidencePage, ProjectEvidenceService } from "./projectSavedEvidence";

function current(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("已取消", "AbortError");
}
export const desktopProjectEvidenceService: ProjectEvidenceService = {
  async query(input, signal) {
    current(signal);
    const page = await invoke<ProjectEvidencePage>("sidera_project_saved_evidence_query", { input });
    current(signal); return page;
  },
  async get(input, signal) {
    current(signal);
    const detail = await invoke<ProjectEvidenceDetail>("sidera_project_saved_evidence_get", { input });
    current(signal); return detail;
  },
  async titles(input, signal) {
    current(signal);
    const rows = await getPapersByIds(input.databaseDir, input.projectId, [...new Set(input.ids)]);
    current(signal);
    return Object.fromEntries(rows.filter((row) => input.ids.includes(row.id)).map((row) => [row.id, row.title]));
  },
};
