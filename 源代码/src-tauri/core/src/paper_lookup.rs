use rusqlite::{params, Connection, OptionalExtension, Row};

/// Resolve the exact ID returned by import first. The project-prefixed form is
/// only a compatibility fallback for older callers; both routes stay inside
/// the requested project. IDs and document associations are never rewritten.
pub fn get_project_papers_by_ids<T, F>(
    conn: &Connection,
    project_id: &str,
    ids: &[String],
    mut row_to_paper: F,
) -> Result<Vec<T>, String>
where
    F: FnMut(&Row<'_>) -> rusqlite::Result<T>,
{
    let mut stmt = conn
        .prepare(
            "SELECT id, project_id, source, title, abstract, authors, categories, field, published_date, year, url, doi, created_at, updated_at
             FROM papers WHERE project_id = ?1 AND id IN (?2, ?3)
             ORDER BY CASE WHEN id = ?2 THEN 0 ELSE 1 END LIMIT 1",
        )
        .map_err(|error| error.to_string())?;
    let prefix = format!("{project_id}:");
    let mut papers = Vec::new();
    for id in ids {
        let legacy_id = if id.starts_with(&prefix) {
            id.clone()
        } else {
            format!("{prefix}{id}")
        };
        if let Some(paper) = stmt
            .query_row(params![project_id, id, legacy_id], |row| row_to_paper(row))
            .optional()
            .map_err(|error| error.to_string())?
        {
            papers.push(paper);
        }
    }
    Ok(papers)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::ensure_library_schema(&conn).unwrap();
        for (id, project, title) in [
            ("paper-new", "p", "Reviewed import"),
            ("p:legacy", "p", "Legacy paper"),
            ("collision", "p", "Exact paper"),
            ("p:collision", "p", "Different legacy paper"),
            ("paper-foreign", "other", "Other project"),
            ("p:foreign", "other", "Foreign row with misleading prefix"),
        ] {
            conn.execute(
                "INSERT INTO papers(id, project_id, source, title, abstract, field, created_at, updated_at)
                 VALUES (?1, ?2, 'fixture', ?3, 'abstract', 'field', 'now', 'now')",
                params![id, project, title],
            )
            .unwrap();
        }
        conn
    }

    fn lookup(conn: &Connection, project: &str, ids: &[&str]) -> Vec<(String, String)> {
        get_project_papers_by_ids(
            conn,
            project,
            &ids.iter().map(|id| id.to_string()).collect::<Vec<_>>(),
            |row| Ok((row.get(0)?, row.get(3)?)),
        )
        .unwrap()
    }

    #[test]
    fn reviewed_import_exact_id_is_not_prefixed() {
        let conn = fixture();
        assert_eq!(
            lookup(&conn, "p", &["paper-new"]),
            vec![("paper-new".into(), "Reviewed import".into())]
        );
    }

    #[test]
    fn legacy_prefixed_id_is_returned_unchanged() {
        let conn = fixture();
        assert_eq!(
            lookup(&conn, "p", &["p:legacy"]),
            vec![("p:legacy".into(), "Legacy paper".into())]
        );
    }

    #[test]
    fn legacy_unprefixed_id_still_resolves_within_project() {
        let conn = fixture();
        assert_eq!(
            lookup(&conn, "p", &["legacy"]),
            vec![("p:legacy".into(), "Legacy paper".into())]
        );
    }

    #[test]
    fn exact_id_wins_over_a_different_legacy_row() {
        let conn = fixture();
        assert_eq!(
            lookup(&conn, "p", &["collision"]),
            vec![("collision".into(), "Exact paper".into())]
        );
    }

    #[test]
    fn neither_exact_nor_legacy_route_crosses_project_boundary() {
        let conn = fixture();
        assert!(lookup(&conn, "p", &["paper-foreign", "foreign", "p:foreign"]).is_empty());
        assert!(lookup(&conn, "other", &["paper-new", "p:legacy"]).is_empty());
    }

    #[test]
    fn preserves_input_order_and_duplicate_behavior_skips_only_missing() {
        let conn = fixture();
        assert_eq!(
            lookup(&conn, "p", &["legacy", "missing", "paper-new", "paper-new"]),
            vec![
                ("p:legacy".into(), "Legacy paper".into()),
                ("paper-new".into(), "Reviewed import".into()),
                ("paper-new".into(), "Reviewed import".into()),
            ]
        );
        assert!(lookup(&conn, "p", &[]).is_empty());
    }

    #[test]
    fn read_only_lookup_preserves_stored_identity_and_library_revision() {
        let conn = fixture();
        let changes = conn.total_changes();
        conn.pragma_update(None, "query_only", true).unwrap();
        assert_eq!(lookup(&conn, "p", &["paper-new", "legacy"]).len(), 2);
        assert_eq!(conn.total_changes(), changes);
    }

    #[test]
    fn database_and_row_mapping_failures_are_not_silenced() {
        let conn = fixture();
        let mapping = get_project_papers_by_ids(&conn, "p", &["paper-new".into()], |row| {
            row.get::<_, String>(99)
        });
        assert!(mapping.is_err());
        assert!(get_project_papers_by_ids(
            &Connection::open_in_memory().unwrap(),
            "p",
            &["paper-new".into()],
            |row| row.get::<_, String>(0),
        )
        .is_err());
    }
}
