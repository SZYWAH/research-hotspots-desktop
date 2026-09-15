//! Headless dev-tools audit. No delays, fixture controls or event observers are
//! compiled into the ordinary desktop build.
use super::*;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

fn snapshot(
    registry: &SemanticModelingRegistry,
    key: &str,
) -> Result<SemanticModelingPreviewSnapshotV1, String> {
    registry
        .preview(key)?
        .ok_or_else(|| "AUDIT_PREVIEW_MISSING".into())
}

// Hash the active snapshot and its actual data, not just its pointer.
fn active_fingerprint(conn: &Connection) -> Result<String, String> {
    let mut digest = Sha256::new();
    for sql in [
        "SELECT json_array(s.id,s.library_revision,s.status,s.paper_count,s.hotspot_count,s.membership_count) FROM v20_analysis_snapshots s JOIN v20_analysis_state a ON a.active_snapshot_id=s.id ORDER BY s.id",
        "SELECT json_array(h.snapshot_id,h.hotspot_id,h.payload_json,h.x,h.y,h.z,h.paper_count) FROM v20_hotspots h JOIN v20_analysis_state a ON a.active_snapshot_id=h.snapshot_id ORDER BY h.hotspot_id",
        "SELECT json_array(m.snapshot_id,m.paper_id,m.hotspot_id,m.x,m.y,m.z,m.score) FROM v20_paper_memberships m JOIN v20_analysis_state a ON a.active_snapshot_id=m.snapshot_id ORDER BY m.paper_id",
    ] {
        let mut statement = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
        for row in rows {
            digest.update(row.map_err(|e| e.to_string())?.as_bytes());
            digest.update(b"\n");
        }
    }
    Ok(format!("{:x}", digest.finalize()))
}

pub(super) fn audit_control_recovery(database_path: &Path) -> Result<serde_json::Value, String> {
    let conn = Connection::open(database_path).map_err(|e| e.to_string())?;
    let registry = SemanticModelingRegistry::default();
    let key = cluster_task_key(database_path, "project-default");
    let mut cases = Vec::new();
    for action in ["resume", "cancel", "commit-failure"] {
        let before = active_fingerprint(&conn)?;
        let mut permit = registry.try_start(
            key.clone(),
            semantic_modeling_database_identity(database_path),
            "project-default".into(),
            Some(format!("audit-live-{action}")),
        )?;
        let events = Arc::new(Mutex::new(Vec::<SemanticModelingPreviewEventV1>::new()));
        let events_sink = Arc::clone(&events);
        let paused_once = AtomicBool::new(false);
        let pause_registry = registry.clone();
        let pause_key = key.clone();
        let (paused_tx, paused_rx) = mpsc::channel();
        permit.task.preview.audit_observer = Some(Arc::new(move |event| {
            events_sink.lock().unwrap().push(event.clone());
            // Request a genuine pause immediately after a real cache batch was
            // recorded. Return immediately; only the production control blocks.
            if event.stage == "cache-check"
                && event.counts.paper_processed > 0
                && !paused_once.swap(true, Ordering::SeqCst)
            {
                let result =
                    control_semantic_modeling_task(&pause_registry, &pause_key, "pause", None)
                        .map(|_| ());
                let _ = paused_tx.send(result);
            }
        }));
        registry
            .controls
            .lock()
            .unwrap()
            .insert(key.clone(), permit.task.clone());
        let task = permit.task.clone();
        let worker_path = database_path.to_path_buf();
        let (done_tx, done_rx) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            let result = cluster_library_from_database_path_controlled(
                worker_path,
                "project-default",
                semantic_embedding::SemanticEmbeddingDevice::Cpu,
                Some(&task),
                None,
            );
            if let Err(error) = &result {
                finish_semantic_modeling_preview(&task, None, Err(error));
            }
            let _ = done_tx.send(result.map(|value| value.snapshot_id));
        });

        let checked = (|| -> Result<serde_json::Value, String> {
            paused_rx
                .recv_timeout(Duration::from_secs(15))
                .map_err(|e| format!("AUDIT_NO_BATCH_PAUSE:{e}"))??;
            let paused = snapshot(&registry, &key)?;
            if paused.status != "paused" || !paused.temporary || paused.counts.paper_processed == 0
            {
                return Err("AUDIT_INVALID_PAUSED_BATCH".into());
            }
            if done_rx.recv_timeout(Duration::from_millis(350)).is_ok() {
                return Err("AUDIT_WORKER_IGNORED_PAUSE".into());
            }
            let recovered = snapshot(&registry, &key)?;
            if serde_json::to_value(&paused).unwrap() != serde_json::to_value(&recovered).unwrap()
                || active_fingerprint(&conn)? != before
            {
                return Err("AUDIT_PAUSED_STATE_OR_ACTIVE_DATA_CHANGED".into());
            }
            if action == "commit-failure" {
                // A persistent trigger in this isolated fixture also applies to
                // the worker's connection; it aborts the real transaction.
                conn.execute_batch("CREATE TRIGGER audit_reject_snapshot BEFORE INSERT ON v20_analysis_snapshots BEGIN SELECT RAISE(ABORT,'AUDIT_COMMIT_FAILURE'); END;")
                    .map_err(|e| e.to_string())?;
            }
            control_semantic_modeling_task(
                &registry,
                &key,
                if action == "cancel" {
                    "cancel"
                } else {
                    "resume"
                },
                None,
            )?;
            let result = done_rx
                .recv_timeout(Duration::from_secs(20))
                .map_err(|e| format!("AUDIT_WORKER_TIMEOUT:{e}"))?;
            let terminal = snapshot(&registry, &key)?;
            let after = active_fingerprint(&conn)?;
            match action {
                "resume" => {
                    let committed_id = result?;
                    if terminal.status != "committed"
                        || terminal.temporary
                        || terminal.snapshot_id.as_deref() != Some(committed_id.as_str())
                        || before == after
                    {
                        return Err("AUDIT_RESUME_COMMIT_FAILED".into());
                    }
                    let state = read_analysis_state(&conn, "project-default")?
                        .ok_or("AUDIT_ACTIVE_MISSING")?;
                    if state.active_snapshot_id != committed_id
                        || terminal.counts.assignments != state.membership_count as usize
                        || terminal.counts.proto_hotspots != state.hotspot_count as usize
                    {
                        return Err("AUDIT_COMMIT_COUNTS_MISMATCH".into());
                    }
                }
                "cancel" => {
                    if result.as_ref().err().map(String::as_str)
                        != Some("SEMANTIC_MODELING_CANCELLED")
                        || terminal.status != "cancelled"
                        || !terminal.temporary
                        || before != after
                    {
                        return Err("AUDIT_CANCEL_DID_NOT_PRESERVE_ACTIVE_DATA".into());
                    }
                }
                _ => {
                    if !result
                        .as_ref()
                        .err()
                        .is_some_and(|e| e.contains("AUDIT_COMMIT_FAILURE"))
                        || terminal.status != "failed"
                        || !terminal.temporary
                        || before != after
                    {
                        return Err("AUDIT_FAILED_COMMIT_DID_NOT_ROLL_BACK".into());
                    }
                }
            }
            let captured = events.lock().unwrap().clone();
            if captured
                .windows(2)
                .any(|pair| pair[1].sequence <= pair[0].sequence)
            {
                return Err("AUDIT_EVENT_ORDER_INVALID".into());
            }
            if action != "resume"
                && captured
                    .iter()
                    .any(|event| event.kind == ModelingPreviewEventKind::Commit)
            {
                return Err("AUDIT_FALSE_COMMIT_EVENT".into());
            }
            Ok(serde_json::json!({
                "action": action, "status": "PASS", "pauseObservedMs": 350,
                "activeFingerprintBefore": before, "activeFingerprintAfter": after,
                "pausedSnapshot": paused, "recoveredPausedSnapshot": recovered,
                "terminalSnapshot": terminal, "events": captured,
            }))
        })();
        // Always release the production wait before joining, including failures.
        permit.task.control.cancel();
        worker
            .join()
            .map_err(|_| "AUDIT_WORKER_PANIC".to_string())?;
        if action == "commit-failure" {
            conn.execute_batch("DROP TRIGGER IF EXISTS audit_reject_snapshot;")
                .map_err(|e| e.to_string())?;
        }
        drop(permit);
        if registry.status(&key)?.is_some() {
            return Err("AUDIT_CONTROL_LEAK".into());
        }
        cases.push(checked?);
    }
    let restarted_registry = SemanticModelingRegistry::default();
    if restarted_registry.preview(&key)?.is_some() || restarted_registry.status(&key)?.is_some() {
        return Err("AUDIT_FALSE_PROCESS_RESTART_RECOVERY".into());
    }
    Ok(serde_json::json!({ "status": "PASS", "cases": cases,
        "freshProcessRegistry": "EMPTY", "controlCleanup": "PASS" }))
}
