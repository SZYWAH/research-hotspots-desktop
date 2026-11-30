export const SIDERA_RECORD_LOCATOR_UNAVAILABLE_MESSAGE = "原始记录暂无法定位，摘要仍可查看";

/** Does not echo vendor URLs or authentication material into a notice. */
export function sideraRecordNavigationErrorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error ?? "");
  if ([
    "SIDERA_WHU_RECORD_NAVIGATION_UNAVAILABLE",
    "SIDERA_RESEARCH_SEARCH_LOCATOR_UNAVAILABLE",
  ].some((value) => code.includes(value))) {
    return `${SIDERA_RECORD_LOCATOR_UNAVAILABLE_MESSAGE}。当前结果和查询已保留。`;
  }
  if (code.includes("SIDERA_WHU_RECORD_URL_REJECTED") || code.includes("SIDERA_WHU_RECORD_NAVIGATION_AMBIGUOUS")) {
    return "原始记录地址未通过安全或身份校验，已阻止打开。摘要仍可查看；不会自动跳转其他网站或重新登录。";
  }
  if ([
    "SIDERA_RESEARCH_SEARCH_LOCATOR_STALE",
    "SIDERA_RESEARCH_SEARCH_CANDIDATE_STALE",
    "SIDERA_RESEARCH_SEARCH_SNAPSHOT_UNAVAILABLE",
    "SIDERA_INSTITUTION_RESULT_STALE",
  ].some((value) => code.includes(value))) {
    return "原始记录定位已失效。当前摘要仍可查看；请重试同一目标，或由你重新发起检索。";
  }
  return "原始记录暂无法打开，请重试同一目标。当前查询和摘要已保留；不会自动重新登录。";
}
