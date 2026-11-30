// Exercise production approval dispatch and actual fixture file operations.
// No user approvals, provider, shell command, or institution connection is used.
fn pending_file_approval(host: &MockHost, id: &str, path: &str) -> String {
    host.request(id, "sidera_write_file", json!({"path":path,"content":"fixture","overwrite":false}));
    host.runtime.inner.lock().unwrap().pending_approval.as_ref().unwrap().request.approval_id.clone()
}

fn decide_file(host: &MockHost, approval_id: &str, decision: &str) -> Result<(), String> {
    host.runtime.decide_tool_approval(&host.app, SideraToolApprovalDecisionInput {
        approval_id:approval_id.into(), decision:decision.into(),
    })
}

#[test]
fn approval_boundary_precancelled_file_mutations_do_not_touch_targets() {
    let host = MockHost::real_rag();
    let cancelled = SystemToolExecution::default();
    cancelled.cancel();
    let existing = host.fixture_root.join("existing.txt");
    fs::write(&existing, "original").unwrap();
    for (tool, params) in [
        ("sidera_write_file", json!({"path":"new/never.txt","content":"fixture"})),
        ("sidera_write_file", json!({"path":"existing.txt","content":"overwrite","overwrite":true})),
        ("sidera_edit_file", json!({"path":"existing.txt","expected":"original","replacement":"changed"})),
        ("sidera_delete_path", json!({"path":"existing.txt"})),
    ] {
        let result = execute_system_tool(tool, &params, &host.fixture_root, Some(&cancelled));
        assert!(result.is_err(), "{tool} accepted a cancelled execution: {result:?}");
        assert_eq!(fs::read_to_string(&existing).unwrap(), "original");
        assert!(!host.fixture_root.join("new").exists(), "Cancellation must precede even directory creation");
    }
}

#[test]
fn approval_boundary_stop_then_old_decision_is_inert_and_terminal_once() {
    let host = MockHost::real_rag(); host.begin("round1", false);
    let approval = pending_file_approval(&host, "stopped", "stopped.txt");
    host.runtime.abort_turn(SideraPiAbortTurnInput {session_id:"session".into(),message_id:"round1".into()}).unwrap();
    assert!(decide_file(&host, &approval, "approved").is_err());
    host.rpc(json!({"type":"agent_settled"}));
    assert!(!host.fixture_root.join("stopped.txt").exists());
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn approval_boundary_wrong_id_preserves_valid_request_and_approval_executes_once() {
    let host = MockHost::real_rag(); host.begin("round1", false);
    let approval = pending_file_approval(&host, "valid", "valid.txt");
    assert_eq!(decide_file(&host, "wrong-id", "approved").unwrap_err(), "SIDERA_TOOL_APPROVAL_MISMATCH");
    assert!(!host.fixture_root.join("valid.txt").exists());
    decide_file(&host, &approval, "approved").unwrap();
    assert_eq!(host.responses(1)[0].1["ok"], true);
    assert_eq!(fs::read_to_string(host.fixture_root.join("valid.txt")).unwrap(), "fixture");
    assert!(decide_file(&host, &approval, "approved").is_err());
    assert!(decide_file(&host, &approval, "rejected").is_err());
    assert_eq!(host.wire.lock().unwrap().iter().filter(|v| v["id"] == "request-valid").count(), 1);
}

#[test]
fn approval_boundary_rejection_cannot_be_replayed_as_approval() {
    let host = MockHost::real_rag(); host.begin("round1", false);
    let approval = pending_file_approval(&host, "rejected", "rejected.txt");
    decide_file(&host, &approval, "rejected").unwrap();
    assert_eq!(host.responses(1)[0].1["error"], "SIDERA_TOOL_REJECTED_BY_USER");
    assert!(decide_file(&host, &approval, "approved").is_err());
    assert!(!host.fixture_root.join("rejected.txt").exists());
}

#[test]
fn approval_boundary_new_round_process_and_workspace_invalidate_old_decisions() {
    for boundary in ["round", "process", "project", "library"] {
        let host = MockHost::real_rag(); host.begin("round1", false);
        let approval = pending_file_approval(&host, "old", "old.txt");
        // Workspace switching uses this same production stop, not merely an owner-label change.
        if boundary == "round" {
            // Deterministically place an old pending envelope against a newer
            // turn revision; ordinary abort intentionally blocks process reuse.
            let mut inner = host.runtime.inner.lock().unwrap();
            let turn = inner.process.as_mut().unwrap().active_turn.as_mut().unwrap();
            turn.revision += 1;
            turn.message_id = "round2".into();
        } else {
            host.runtime.stop_session(Some(&host.app));
        }
        assert!(decide_file(&host, &approval, "approved").is_err(), "{boundary}");
        assert!(!host.fixture_root.join("old.txt").exists());
        if boundary == "round" {
            assert_eq!(host.runtime.status().active_message_id.as_deref(), Some("round2"));
        }
    }
}

#[test]
fn approval_boundary_stop_before_mutation_blocks_but_after_entry_does_not_fake_rollback() {
    for stop_after_entry in [false, true] {
        let host = MockHost::real_rag(); host.begin("round1", false);
        let approval = pending_file_approval(&host, "racing", "racing.txt");
        let runtime = host.runtime.clone(); let app = host.app.clone();
        let (reached_tx, reached_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let worker = thread::spawn(move || {
            FILE_MUTATION_TEST_GATE.with(|hook| *hook.borrow_mut() = Some(Box::new(move |entered| {
                if entered == stop_after_entry {
                    reached_tx.send(()).unwrap();
                    release_rx.recv_timeout(Duration::from_secs(5)).unwrap();
                }
            })));
            runtime.decide_tool_approval(&app, SideraToolApprovalDecisionInput {approval_id:approval,decision:"approved".into()})
        });
        reached_rx.recv_timeout(Duration::from_secs(3)).unwrap();
        host.runtime.abort_turn(SideraPiAbortTurnInput {session_id:"session".into(),message_id:"round1".into()}).unwrap();
        assert!(!host.fixture_root.join("racing.txt").exists());
        release_tx.send(()).unwrap();
        assert_eq!(worker.join().unwrap().unwrap_err(), "SIDERA_TOOL_APPROVAL_EXPIRED");
        assert_eq!(host.fixture_root.join("racing.txt").exists(), stop_after_entry);
        if stop_after_entry { assert_eq!(fs::read_to_string(host.fixture_root.join("racing.txt")).unwrap(), "fixture"); }
        host.rpc(json!({"type":"agent_settled"}));
        assert_eq!(host.terminals().len(), 1);
    }
}

#[test]
fn approval_boundary_late_a_decision_does_not_consume_b_approval() {
    use crate::sidera_pi_sessions::SideraPiSessionPool;
    let a = MockHost::real_rag(); let b = MockHost::real_rag();
    let pool = SideraPiSessionPool::default();
    for (host, id) in [(&a, "a"), (&b, "b")] {
        pool.attach_mock(id, host.database.clone(), host.runtime.clone(), false);
        host.begin("round1", false);
    }
    let old = pending_file_approval(&a, "a-write", "a.txt");
    let valid = pending_file_approval(&b, "b-write", "b.txt");
    a.runtime.stop_session(Some(&a.app));
    assert!(pool.decide_tool_approval(&b.app, SideraToolApprovalDecisionInput {approval_id:old,decision:"approved".into()}).is_err());
    assert!(b.runtime.inner.lock().unwrap().pending_approval.is_some());
    decide_file(&b, &valid, "approved").unwrap();
    assert_eq!(b.responses(1)[0].1["ok"], true);
    assert!(!a.fixture_root.join("a.txt").exists());
    assert_eq!(fs::read_to_string(b.fixture_root.join("b.txt")).unwrap(), "fixture");
}

#[test]
fn approval_boundary_no_overwrite_preserves_existing_file() {
    let host = MockHost::real_rag(); host.begin("round1", false);
    fs::write(host.fixture_root.join("existing.txt"), "original").unwrap();
    let approval = pending_file_approval(&host, "existing", "existing.txt");
    decide_file(&host, &approval, "approved").unwrap();
    assert_eq!(host.responses(1)[0].1["error"], "SIDERA_TOOL_FILE_EXISTS");
    assert_eq!(fs::read_to_string(host.fixture_root.join("existing.txt")).unwrap(), "original");
}

#[test]
fn approval_boundary_no_overwrite_is_atomic_against_a_file_appearing_after_preflight() {
    let host = MockHost::real_rag();
    let path = host.fixture_root.join("appeared.txt");
    let other = path.clone();
    FILE_MUTATION_TEST_GATE.with(|hook| *hook.borrow_mut() = Some(Box::new(move |entered| {
        if entered { fs::write(&other, "other writer").unwrap(); }
    })));
    let execution = SystemToolExecution::default();
    let result = execute_system_tool("sidera_write_file", &json!({"path":"appeared.txt","content":"must not overwrite"}), &host.fixture_root, Some(&execution));
    FILE_MUTATION_TEST_GATE.with(|hook| *hook.borrow_mut() = None);
    assert_eq!(result.unwrap_err(), "SIDERA_TOOL_FILE_EXISTS");
    assert_eq!(fs::read_to_string(path).unwrap(), "other writer");
}
