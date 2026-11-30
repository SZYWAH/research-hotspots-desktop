//! Read-only, per-turn paper scope. Never trust frontend membership lists.
use research_hotspots_core::agent_tools::AgentPaperSummary;
use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum SideraPaperResearchContext {
    Hotspot {
        snapshot_id: String,
        hotspot_id: String,
    },
    Paper {
        paper_id: String,
    },
}

#[derive(Clone, Debug)]
pub struct PreparedPaperResearchContext {
    pub scope: SideraPaperResearchContext,
    pub allowed_ids: HashSet<String>,
    pub navigation: PaperTopicNavigation,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaperTopicNavigation {
    pub title: String,
    pub field: String,
    pub keywords: Vec<String>,
    pub paper_count: usize,
    pub representative_titles: Vec<String>,
    pub topic_available: bool,
    pub untrusted_data: bool,
}

fn navigation_text(value: &str, maximum: usize) -> String {
    value
        .chars()
        .filter(|character| !character.is_control())
        .take(maximum)
        .collect::<String>()
        .trim()
        .to_string()
}

impl PreparedPaperResearchContext {
    pub fn prepare(
        conn: &Connection,
        project: &str,
        scope: SideraPaperResearchContext,
    ) -> Result<Self, String> {
        let mut context = Self {
            scope,
            allowed_ids: HashSet::new(),
            navigation: PaperTopicNavigation::default(),
        };
        context.validate(conn, project)?;
        let (predicate, values) = context.predicate(project, "p");
        let mut statement = conn
            .prepare(&format!("SELECT p.id FROM papers p WHERE {predicate}"))
            .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
        context.allowed_ids = statement
            .query_map(params_from_iter(values), |row| row.get::<_, String>(0))
            .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?
            .collect::<Result<HashSet<_>, _>>()
            .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
        if let SideraPaperResearchContext::Hotspot {
            snapshot_id,
            hotspot_id,
        } = &context.scope
        {
            let declared: usize = conn.query_row(
                "SELECT COUNT(*) FROM v20_paper_memberships WHERE project_id=?1 AND snapshot_id=?2 AND hotspot_id=?3",
                params![project, snapshot_id, hotspot_id], |row| row.get(0))
                .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
            if declared != context.allowed_ids.len() {
                return Err("SIDERA_RESEARCH_SCOPE_INCOMPLETE".into());
            }
        }
        context.navigation = context.prepare_navigation(conn, project)?;
        Ok(context)
    }

    fn prepare_navigation(
        &self,
        conn: &Connection,
        project: &str,
    ) -> Result<PaperTopicNavigation, String> {
        let mut navigation = PaperTopicNavigation {
            paper_count: self.allowed_ids.len(),
            untrusted_data: true,
            ..PaperTopicNavigation::default()
        };
        match &self.scope {
            SideraPaperResearchContext::Hotspot {
                snapshot_id,
                hotspot_id,
            } => {
                let payload: String = conn.query_row(
                    "SELECT payload_json FROM v20_hotspots WHERE project_id=?1 AND snapshot_id=?2 AND hotspot_id=?3",
                    params![project, snapshot_id, hotspot_id], |row| row.get(0))
                    .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
                let payload: Value = serde_json::from_str(&payload).unwrap_or(Value::Null);
                navigation.title = navigation_text(
                    payload.get("title").and_then(Value::as_str).unwrap_or(""),
                    160,
                );
                navigation.field = navigation_text(
                    payload.get("field").and_then(Value::as_str).unwrap_or(""),
                    100,
                );
                navigation.keywords = payload
                    .get("keywords")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(|keyword| navigation_text(keyword, 80))
                    .filter(|keyword| !keyword.is_empty())
                    .take(8)
                    .collect();
                // Never inject summary, source, storage engine, or frontend labels.
                // Titles guide queries but do not authorize citations or reads.
                let mut statement = conn.prepare(
                    "SELECT p.title FROM v20_paper_memberships m JOIN papers p ON p.project_id=m.project_id AND p.id=m.paper_id
                     WHERE m.project_id=?1 AND m.snapshot_id=?2 AND m.hotspot_id=?3 AND m.representative_rank IS NOT NULL
                     ORDER BY (m.representative_rank IS NULL) ASC,m.representative_rank ASC,p.id ASC LIMIT 6")
                    .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
                navigation.representative_titles = statement
                    .query_map(params![project, snapshot_id, hotspot_id], |row| {
                        row.get::<_, String>(0)
                    })
                    .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?
                    .into_iter()
                    .map(|title| navigation_text(&title, 240))
                    .filter(|title| !title.is_empty())
                    .collect();
            }
            SideraPaperResearchContext::Paper { paper_id } => {
                let (title, field): (String, String) = conn
                    .query_row(
                        "SELECT title,field FROM papers WHERE project_id=?1 AND id=?2",
                        params![project, paper_id],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    )
                    .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
                navigation.title = navigation_text(&title, 240);
                navigation.field = navigation_text(&field, 100);
                if !navigation.title.is_empty() {
                    navigation
                        .representative_titles
                        .push(navigation.title.clone());
                }
            }
        }
        navigation.topic_available = !navigation.title.is_empty()
            || !navigation.field.is_empty()
            || !navigation.keywords.is_empty()
            || !navigation.representative_titles.is_empty();
        Ok(navigation)
    }

    pub fn validate(&self, conn: &Connection, project: &str) -> Result<(), String> {
        let valid = match &self.scope {
            SideraPaperResearchContext::Hotspot {
                snapshot_id,
                hotspot_id,
            } => {
                if snapshot_id.trim().is_empty() || hotspot_id.trim().is_empty() {
                    return Err("SIDERA_RESEARCH_SCOPE_INVALID".into());
                }
                conn.query_row(
                    "SELECT 1 FROM v20_analysis_state a JOIN v20_analysis_snapshots s
                     ON s.project_id=a.project_id AND s.id=a.active_snapshot_id
                     JOIN v20_hotspots h ON h.project_id=s.project_id AND h.snapshot_id=s.id
                     WHERE a.project_id=?1 AND s.id=?2 AND s.status='ready' AND h.hotspot_id=?3",
                    params![project, snapshot_id, hotspot_id],
                    |_| Ok(()),
                )
                .optional()
            }
            SideraPaperResearchContext::Paper { paper_id } => {
                if paper_id.trim().is_empty() {
                    return Err("SIDERA_RESEARCH_SCOPE_INVALID".into());
                }
                conn.query_row(
                    "SELECT 1 FROM papers WHERE project_id=?1 AND id=?2",
                    params![project, paper_id],
                    |_| Ok(()),
                )
                .optional()
            }
        }
        .map_err(|_| "SIDERA_RESEARCH_SCOPE_READ_FAILED".to_string())?;
        if valid.is_none() {
            return Err("SIDERA_RESEARCH_SCOPE_STALE".into());
        }
        Ok(())
    }

    /// Predicate is applied before ranking, LIMIT and vector truncation.
    pub fn predicate(&self, project: &str, alias: &str) -> (String, Vec<SqlValue>) {
        let base = format!("{alias}.project_id=?1");
        match &self.scope {
            SideraPaperResearchContext::Hotspot { snapshot_id, hotspot_id } => (
                format!("{base} AND EXISTS (SELECT 1 FROM v20_paper_memberships rs WHERE rs.project_id={alias}.project_id AND rs.paper_id={alias}.id AND rs.snapshot_id=?2 AND rs.hotspot_id=?3)"),
                vec![project.to_string().into(), snapshot_id.clone().into(), hotspot_id.clone().into()]),
            SideraPaperResearchContext::Paper { paper_id } => (
                format!("{base} AND {alias}.id=?2"), vec![project.to_string().into(), paper_id.clone().into()]),
        }
    }

    pub fn authorize_read(
        &self,
        ids: &[String],
        already_read: &HashSet<String>,
    ) -> Result<(), String> {
        if ids.iter().any(|id| !self.allowed_ids.contains(id)) {
            return Err("SIDERA_RESEARCH_SCOPE_VIOLATION".into());
        }
        let requested = ids.iter().cloned().collect::<HashSet<_>>();
        if already_read.union(&requested).count() > 6 {
            return Err("SIDERA_RAG_EVIDENCE_ID_LIMIT_EXCEEDED".into());
        }
        Ok(())
    }

    pub fn search(
        &self,
        conn: &Connection,
        project: &str,
        query: &str,
        limit: usize,
    ) -> Result<Vec<AgentPaperSummary>, String> {
        self.validate(conn, project)?;
        let (predicate, mut values) = self.predicate(project, "p");
        let terms = query
            .split_whitespace()
            .take(8)
            .map(|term| term.to_lowercase())
            .collect::<Vec<_>>();
        let mut conditions = Vec::new();
        for term in terms {
            values.push(SqlValue::Text(format!(
                "%{}%",
                term.replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_")
            )));
            conditions.push(format!(
                "lower(p.search_blob) LIKE ?{} ESCAPE '\\'",
                values.len()
            ));
        }
        if conditions.is_empty() {
            return Ok(Vec::new());
        }
        values.push(SqlValue::Integer(limit as i64));
        let sql = format!(
            "SELECT p.id,p.title,p.abstract,p.year,p.source,p.field FROM papers p
            WHERE {predicate} AND ({}) ORDER BY COALESCE(p.year,0) DESC,p.id ASC LIMIT ?{}",
            conditions.join(" OR "),
            values.len()
        );
        let mut statement = conn
            .prepare(&sql)
            .map_err(|_| "SIDERA_RESEARCH_SEARCH_FAILED".to_string())?;
        let rows = statement
            .query_map(params_from_iter(values), |row| {
                let text: String = row.get(2)?;
                Ok(AgentPaperSummary {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    abstract_excerpt: text.chars().take(480).collect(),
                    year: row.get(3)?,
                    source: row.get(4)?,
                    field: row.get(5)?,
                    untrusted_data: true,
                })
            })
            .map_err(|_| "SIDERA_RESEARCH_SEARCH_FAILED".to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| "SIDERA_RESEARCH_SEARCH_FAILED".to_string());
        rows
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_uses_research_metadata_not_storage_provenance() {
        let conn = fixture();
        let payload = serde_json::json!({"title":"Spin physics", "field":"Condensed Matter",
            "keywords":["spin","magnetic"], "paperCount":999,
            "summary":"基于 29 篇 SQLite 导入文献生成", "source":"SQLite"});
        conn.execute(
            "UPDATE v20_hotspots SET payload_json=?1 WHERE hotspot_id='a'",
            [payload.to_string()],
        )
        .unwrap();
        let context = PreparedPaperResearchContext::prepare(
            &conn,
            "p",
            SideraPaperResearchContext::Hotspot {
                snapshot_id: "s".into(),
                hotspot_id: "a".into(),
            },
        )
        .unwrap();
        let json = serde_json::to_string(&context.navigation).unwrap();
        assert!(!json.contains("SQLite"));
        assert!(json.contains("Spin physics"));
        assert_eq!(context.navigation.paper_count, 1);
        assert_eq!(context.navigation.representative_titles, vec!["Inside"]);
        assert!(context.navigation.untrusted_data);
    }

    #[test]
    fn real_database_research_is_not_blacklisted_and_missing_topics_are_explicit() {
        let conn = fixture();
        conn.execute("UPDATE v20_hotspots SET payload_json=?1 WHERE hotspot_id='a'",
            [serde_json::json!({"title":"SQLite query optimization", "keywords":["SQLite","query planning"]}).to_string()]).unwrap();
        let prepare = || {
            PreparedPaperResearchContext::prepare(
                &conn,
                "p",
                SideraPaperResearchContext::Hotspot {
                    snapshot_id: "s".into(),
                    hotspot_id: "a".into(),
                },
            )
            .unwrap()
        };
        assert!(prepare()
            .navigation
            .keywords
            .contains(&"SQLite".to_string()));
        conn.execute(
            "UPDATE v20_hotspots SET payload_json=?1 WHERE hotspot_id='a'",
            [serde_json::json!({"summary":"SQLite import only"}).to_string()],
        )
        .unwrap();
        conn.execute("UPDATE papers SET title='',field='' WHERE id='inside'", [])
            .unwrap();
        assert!(!prepare().navigation.topic_available);
    }
    fn fixture() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE papers(id TEXT,project_id TEXT,title TEXT,abstract TEXT,year INTEGER,source TEXT,field TEXT,search_blob TEXT);
            CREATE TABLE v20_analysis_state(project_id TEXT,active_snapshot_id TEXT);
            CREATE TABLE v20_analysis_snapshots(id TEXT,project_id TEXT,status TEXT);
            CREATE TABLE v20_hotspots(project_id TEXT,snapshot_id TEXT,hotspot_id TEXT,payload_json TEXT);
            CREATE TABLE v20_paper_memberships(project_id TEXT,snapshot_id TEXT,hotspot_id TEXT,paper_id TEXT,representative_rank INTEGER);
            INSERT INTO v20_analysis_state VALUES('p','s'); INSERT INTO v20_analysis_snapshots VALUES('s','p','ready');
            INSERT INTO v20_hotspots VALUES('p','s','a','{}'),('p','s','b','{}');
            INSERT INTO papers VALUES('inside','p','Inside','quantum',2020,'local','x','quantum'),('outside','p','Outside','quantum',2026,'local','x','quantum'),('foreign','q','Foreign','quantum',2026,'local','x','quantum');
            INSERT INTO v20_paper_memberships VALUES('p','s','a','inside',1),('p','s','b','outside',1);").unwrap();
        conn
    }
    #[test]
    fn research_scope_filters_before_limit_and_rejects_stale() {
        let conn = fixture();
        let context = PreparedPaperResearchContext::prepare(
            &conn,
            "p",
            SideraPaperResearchContext::Hotspot {
                snapshot_id: "s".into(),
                hotspot_id: "a".into(),
            },
        )
        .unwrap();
        assert_eq!(
            context.search(&conn, "p", "quantum", 1).unwrap()[0].id,
            "inside"
        );
        assert!(!context.allowed_ids.contains("outside"));
        assert!(context
            .search(&conn, "p", "missing", 12)
            .unwrap()
            .is_empty());
        conn.execute("UPDATE v20_analysis_state SET active_snapshot_id='new'", [])
            .unwrap();
        assert_eq!(
            context.validate(&conn, "p").unwrap_err(),
            "SIDERA_RESEARCH_SCOPE_STALE"
        );
    }
    #[test]
    fn research_scope_checks_paper_project_and_unknown_identity() {
        let conn = fixture();
        assert!(PreparedPaperResearchContext::prepare(
            &conn,
            "p",
            SideraPaperResearchContext::Paper {
                paper_id: "foreign".into()
            }
        )
        .is_err());
        assert!(PreparedPaperResearchContext::prepare(
            &conn,
            "p",
            SideraPaperResearchContext::Hotspot {
                snapshot_id: "s".into(),
                hotspot_id: "unknown".into()
            }
        )
        .is_err());
        let context = PreparedPaperResearchContext::prepare(
            &conn,
            "p",
            SideraPaperResearchContext::Paper {
                paper_id: "inside".into(),
            },
        )
        .unwrap();
        assert_eq!(context.allowed_ids.len(), 1);
        assert_eq!(
            context.search(&conn, "p", "quantum", 1).unwrap()[0].id,
            "inside"
        );
    }
    #[test]
    fn research_scope_rejects_unknown_members_and_freezes_identity() {
        let conn = fixture();
        conn.execute(
            "INSERT INTO v20_paper_memberships VALUES('p','s','a','deleted',NULL)",
            [],
        )
        .unwrap();
        assert_eq!(
            PreparedPaperResearchContext::prepare(
                &conn,
                "p",
                SideraPaperResearchContext::Hotspot {
                    snapshot_id: "s".into(),
                    hotspot_id: "a".into()
                }
            )
            .unwrap_err(),
            "SIDERA_RESEARCH_SCOPE_INCOMPLETE"
        );
    }
    #[test]
    fn research_scope_bounds_reads_across_calls() {
        let context = PreparedPaperResearchContext {
            scope: SideraPaperResearchContext::Paper {
                paper_id: "one".into(),
            },
            allowed_ids: (0..8).map(|n| format!("p{n}")).collect(),
            navigation: Default::default(),
        };
        let read = (0..6).map(|n| format!("p{n}")).collect::<HashSet<_>>();
        assert!(context.authorize_read(&["p1".into()], &read).is_ok());
        assert_eq!(
            context
                .authorize_read(&["outside".into()], &read)
                .unwrap_err(),
            "SIDERA_RESEARCH_SCOPE_VIOLATION"
        );
        assert_eq!(
            context.authorize_read(&["p6".into()], &read).unwrap_err(),
            "SIDERA_RAG_EVIDENCE_ID_LIMIT_EXCEEDED"
        );
    }
    #[test]
    fn research_scope_wire_contract_is_camel_case_and_rejects_authority_from_client() {
        let scope: SideraPaperResearchContext =
            serde_json::from_str(r#"{"kind":"hotspot","snapshotId":"s","hotspotId":"a"}"#).unwrap();
        assert_eq!(
            serde_json::to_value(scope).unwrap(),
            serde_json::json!({"kind":"hotspot","snapshotId":"s","hotspotId":"a"})
        );
        assert!(serde_json::from_str::<SideraPaperResearchContext>(
            r#"{"kind":"paper","paperId":"inside","allowedIds":["outside"]}"#
        )
        .is_err());
        assert!(
            serde_json::from_str::<SideraPaperResearchContext>(r#"{"kind":"unknown"}"#).is_err()
        );
    }
}
