// Production functions are included in the parent module. No Pi/model/network
// or embedding is run. Only an owned Node JSONL echo child is started.

include!("approval_boundary_tests.rs");

#[test]
fn background_sessions_cancel_pending_prompt_and_reject_stale_process_owners() {
    use crate::sidera_pi_sessions::{SideraPiSessionPool, PiSessionOwnerInput};
    let host = MockHost::new(|_, _| panic!("No tool execution is allowed"));
    host.runtime.inner.lock().unwrap().process.as_mut().unwrap().session.session_id = "pending-a".into();
    let pool = SideraPiSessionPool::default();
    pool.attach_mock("pending-a", host.database.clone(), host.runtime.clone(), true);
    let owner = |epoch| PiSessionOwnerInput {
        database_dir:host.database.parent().unwrap().to_string_lossy().into(),
        project_id:"project".into(), process_epoch:Some(epoch),
    };
    let prompt = |message: &str| SideraPiSubmitPromptInput {
        session_id:"pending-a".into(),message_id:message.into(),prompt:"fixture".into(),
        reading_context:None,research_context:None,institution_context:None,
    };
    pool.abort_turn(SideraPiAbortTurnInput { session_id:"pending-a".into(),message_id:"cancel-before-submit".into() }).unwrap();
    assert_eq!(pool.submit_prompt_owned(&host.app, prompt("cancel-before-submit"), Some(&owner(1))).unwrap_err(),
        "SIDERA_PI_TURN_CANCELLED");
    assert!(pool.status(Some("pending-a")).active_message_id.is_none());
    assert_eq!(pool.submit_prompt_owned(&host.app, prompt("stale-process"), Some(&owner(2))).unwrap_err(),
        "SIDERA_PI_SESSION_OWNER_MISMATCH");
    pool.stop_owned_session(Some(&host.app), Some("pending-a"), Some(&owner(2)));
    assert!(pool.status(Some("pending-a")).process_alive, "A stale cleanup must not kill the replacement process");
    pool.submit_prompt_owned(&host.app, prompt("current-process"), Some(&owner(1))).unwrap();
    assert_eq!(pool.status(Some("pending-a")).active_message_id.as_deref(),Some("current-process"));
    pool.stop_owned_session(Some(&host.app), Some("pending-a"), Some(&owner(1)));
    assert!(!pool.status(Some("pending-a")).process_alive);
}

#[test]
fn background_sessions_keep_a_active_when_b_starts_and_stops() {
    use crate::sidera_pi_sessions::SideraPiSessionPool;
    let a = MockHost::new(|_, _| panic!("No model, network, or evidence tool is allowed"));
    let b = MockHost::new(|_, _| panic!("No model, network, or evidence tool is allowed"));
    let pool = SideraPiSessionPool::default();
    for (host, id, message) in [(&a, "conversation-a", "message-a"), (&b, "conversation-b", "message-b")] {
        host.runtime.inner.lock().unwrap().process.as_mut().unwrap().session.session_id = id.into();
        pool.attach_mock(id, host.database.clone(), host.runtime.clone(), true);
        pool.submit_prompt(&host.app, SideraPiSubmitPromptInput {
            session_id: id.into(), message_id: message.into(), prompt: "fixture".into(),
            reading_context: None, research_context: None, institution_context: None,
        }).unwrap();
        host.rpc(json!({"type":"agent_start"}));
    }
    assert_eq!(pool.status(Some("conversation-a")).active_message_id.as_deref(), Some("message-a"));
    assert_eq!(pool.status(Some("conversation-b")).active_message_id.as_deref(), Some("message-b"));
    assert!(pool.status(None).supports_background_sessions);
    assert!(pool.recover_while_idle(|| Ok(())).is_err(), "Browsing must not run crash recovery while A or B is active");
    pool.abort_turn(SideraPiAbortTurnInput { session_id:"conversation-b".into(), message_id:"message-b".into() }).unwrap();
    assert!(!a.runtime.inner.lock().unwrap().process.as_ref().unwrap().active_turn.as_ref().unwrap().abort_requested);
    pool.stop_session(Some(&b.app), Some("conversation-b"));
    assert_eq!(pool.status(Some("conversation-a")).active_message_id.as_deref(), Some("message-a"));
    assert!(pool.status(Some("conversation-a")).process_alive);
    assert!(!pool.status(Some("conversation-b")).process_alive);
    pool.stop_session(Some(&a.app), Some("unknown-conversation"));
    assert!(pool.status(Some("conversation-a")).process_alive, "Unknown target must not fall back to A");
    pool.stop_session(Some(&a.app), Some("conversation-a"));
    pool.recover_while_idle(|| Ok(())).unwrap();
}

#[test]
fn background_sessions_reservation_and_owner_fences_preserve_other_workers() {
    use crate::sidera_pi_sessions::SideraPiSessionPool;
    let reserved = MockHost::new(|_, _| panic!("Tools must not run"));
    reserved.runtime.inner.lock().unwrap().process.as_mut().unwrap().session.session_id = "reserved".into();
    let pool = SideraPiSessionPool::default();
    pool.attach_mock("reserved", reserved.database.clone(), reserved.runtime.clone(), true);
    let config = |conversation: &str, database: PathBuf| PiLaunchConfig {
        project_id:"project".into(), conversation_id:conversation.into(), database_path:database,
        library_root: reserved.fixture_root.clone(), session_root:reserved.fixture_root.clone(),
        provider:"not-a-provider".into(), base_url:"invalid".into(), model:"fixture".into(),
        api_key:String::new(), package_json_path:PathBuf::new(), cache_root:PathBuf::new(), cache_retention:"auto".into(),
    };
    assert_eq!(pool.start_session(&reserved.app, config("reserved", reserved.database.with_extension("other"))).unwrap_err(),
        "SIDERA_PI_SESSION_OWNER_MISMATCH");
    assert_eq!(pool.start_session(&reserved.app, config("reserved", reserved.database.clone())).unwrap_err(),
        "SIDERA_PI_TURN_ALREADY_ACTIVE", "An in-flight start must not be replaced before its prompt arrives");
    assert_eq!(pool.start_session(&reserved.app, config("failed-new-session", reserved.database.clone())).unwrap_err(),
        "SIDERA_PI_PROVIDER_UNSUPPORTED");
    assert!(pool.status(Some("reserved")).process_alive, "A reserved start->submit gap is not idle");
    let touched = Arc::new(AtomicBool::new(false));
    let flag = touched.clone();
    assert!(pool.recover_while_idle(|| { flag.store(true, Ordering::Relaxed); Ok(()) }).is_err());
    assert!(!touched.load(Ordering::Relaxed), "Recovery must not touch storage while a prompt is reserved");
    pool.stop_session(None, None);
    assert!(!pool.status(Some("reserved")).process_alive);
}
use std::io::BufRead;

struct MockHost {
    runtime: Arc<SideraPiRuntimeState>,
    app: AppHandle,
    replies: mpsc::Receiver<Value>,
    database: PathBuf,
    fixture_root: PathBuf,
    wire: Arc<Mutex<Vec<Value>>>,
}

impl MockHost {
    fn new(
        execute: impl Fn(
                &RagJob,
                &mut SideraRagTurnState,
            ) -> Result<crate::sidera_rag::SideraRagToolExecution, String>
            + Send
            + 'static,
    ) -> Self {
        let id = make_tool_nonce(1);
        let database = std::env::temp_dir().join(format!("sidera-bridge-mock-{id}.sqlite"));
        let fixture_root = database.with_extension("");
        fs::create_dir(&fixture_root).unwrap();
        let connection = rusqlite::Connection::open(&database).unwrap();
        connection.execute_batch("CREATE TABLE papers(id TEXT,project_id TEXT,title TEXT,abstract TEXT,authors TEXT,categories TEXT,year INTEGER,source TEXT,field TEXT,doi TEXT,url TEXT,search_blob TEXT,updated_at TEXT);
            INSERT INTO papers VALUES('paper1','project','Spin physics','Magnetic spin evidence','','',2020,'local','physics','','','spin magnetic','now');
            CREATE TABLE v20_analysis_state(project_id TEXT,active_snapshot_id TEXT);
            CREATE TABLE v20_analysis_snapshots(id TEXT,project_id TEXT,status TEXT);
            CREATE TABLE v20_hotspots(project_id TEXT,snapshot_id TEXT,hotspot_id TEXT,payload_json TEXT);
            CREATE TABLE v20_paper_memberships(project_id TEXT,snapshot_id TEXT,hotspot_id TEXT,paper_id TEXT,representative_rank INTEGER);
            INSERT INTO v20_analysis_state VALUES('project','snapshot');
            INSERT INTO v20_analysis_snapshots VALUES('snapshot','project','ready');
            INSERT INTO v20_hotspots VALUES('project','snapshot','hotspot','{\"title\":\"Spin physics\",\"keywords\":[\"spin\"],\"summary\":\"SQLite imported storage\"}');
            INSERT INTO v20_paper_memberships VALUES('project','snapshot','hotspot','paper1',1);").unwrap();
        drop(connection);
        let mut command =
            Command::new(std::env::var("SIDERA_MOCK_NODE").unwrap_or_else(|_| "node".into()));
        command.args(["-e", "require('node:readline').createInterface({input:process.stdin}).on('line',line=>process.stdout.write(line+'\\n'))"])
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command.spawn().unwrap();
        let stdin = Arc::new(Mutex::new(child.stdin.take().unwrap()));
        let stdout = child.stdout.take().unwrap();
        let (reply_tx, replies) = mpsc::channel();
        let wire = Arc::new(Mutex::new(Vec::new()));
        let captured = wire.clone();
        thread::spawn(move || {
            for line in std::io::BufReader::new(stdout)
                .lines()
                .map_while(Result::ok)
            {
                if let Ok(value) = serde_json::from_str::<Value>(&line) {
                    captured.lock().unwrap().push(value.clone());
                    if reply_tx.send(value).is_err() {
                        break;
                    }
                }
            }
        });
        let app = AppHandle::default();
        let inner = Arc::new(Mutex::new(RuntimeInner {
            epoch: 1,
            process: Some(RuntimeProcess {
                child,
                stdin,
                session: SideraPiSessionInfo {
                    session_id: "session".into(),
                    process_epoch: 1,
                    provider: "mock".into(),
                    model: "mock".into(),
                    package_version: PI_PACKAGE_VERSION.into(),
                },
                fingerprint: "mock".into(),
                project_id: "project".into(),
                database_path: database.clone(),
                library_root: fixture_root.clone(),
                tool_nonce: "mock-nonce".into(),
                cache_retention: "auto".into(),
                epoch: 1,
                active_turn: None,
                alive: true,
                blocked: false,
                output_bytes: 0,
                stderr_bytes: 0,
                app: app.clone(),
                retired_turn: None,
            }),
            ..RuntimeInner::default()
        }));
        let (rag_jobs, receiver) = mpsc::sync_channel(RAG_QUEUE_CAPACITY);
        spawn_rag_worker_with(receiver, Arc::downgrade(&inner), execute);
        Self {
            runtime: Arc::new(SideraPiRuntimeState {
                inner,
                rag: Arc::new(SideraRagRuntime::default()),
                rag_jobs,
            }),
            app,
            replies,
            database,
            fixture_root,
            wire,
        }
    }

    fn real_rag() -> Self {
        let rag = SideraRagRuntime::default();
        Self::new(move |job, turn| {
            rag.execute_tool(
                &job.database_path,
                &job.project_id,
                &job.tool,
                job.params.clone(),
                turn,
            )
        })
    }

    fn begin(&self, id: &str, scoped: bool) {
        self.runtime
            .submit_prompt(
                &self.app,
                SideraPiSubmitPromptInput {
                    session_id: "session".into(),
                    message_id: id.into(),
                    prompt: "分析当前热点".into(),
                    reading_context: None,
                    institution_context: None,
                    research_context: scoped.then(|| SideraPaperResearchContext::Hotspot {
                        snapshot_id: "snapshot".into(),
                        hotspot_id: "hotspot".into(),
                    }),
                },
            )
            .unwrap();
        self.rpc(json!({"type":"agent_start"}));
    }

    fn begin_document(&self, id: &str, root: &Path, scope: SideraReadingContextScope) {
        {
            let mut inner = self.runtime.inner.lock().unwrap();
            let process = inner.process.as_mut().unwrap();
            process.database_path = root.join("library.sqlite");
            process.library_root = root.to_path_buf();
        }
        self.runtime
            .submit_prompt(
                &self.app,
                SideraPiSubmitPromptInput {
                    session_id: "session".into(),
                    message_id: id.into(),
                    prompt: "总结当前页".into(),
                    reading_context: Some(scope),
                    institution_context: None,
                    research_context: None,
                },
            )
            .unwrap();
        self.rpc(json!({"type":"agent_start"}));
    }

    fn begin_institution(&self, id: &str) {
        self.runtime.submit_prompt(&self.app, SideraPiSubmitPromptInput {
            session_id: "session".into(), message_id: id.into(), prompt: "检索并分析本次可读取的摘要".into(),
            institution_context: Some(research_hotspots_core::institution_agent::InstitutionContext { institution_id: "whu".into() }),
            reading_context: None, research_context: None,
        }).unwrap();
        self.rpc(json!({"type":"agent_start"}));
    }

    fn rpc(&self, event: Value) {
        let epoch = self
            .runtime
            .inner
            .lock()
            .unwrap()
            .process
            .as_ref()
            .unwrap()
            .epoch;
        handle_rpc_line(
            &Arc::downgrade(&self.runtime.inner),
            &self.runtime.rag_jobs,
            &self.app,
            epoch,
            &serde_json::to_vec(&event).unwrap(),
        );
    }

    fn request(&self, id: &str, tool: &str, params: Value) {
        self.rpc(json!({"type":"tool_execution_start","toolName":tool,"toolCallId":id}));
        self.editor(id, tool, params);
    }

    fn editor(&self, id: &str, tool: &str, params: Value) {
        self.rpc(json!({"type":"extension_ui_request","method":"editor","id":format!("request-{id}"),
            "title":"SIDERA_TOOL_BRIDGE_V1:mock-nonce", "prefill":json!({"protocol":"sidera-pi-tool-bridge-v1",
                "nonce":"mock-nonce","toolCallId":id,"tool":tool,"params":params}).to_string()}));
    }

    fn responses(&self, count: usize) -> Vec<(String, Value)> {
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut result = Vec::new();
        while result.len() < count {
            let value = self
                .replies
                .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .unwrap();
            if value["type"] == "extension_ui_response" {
                result.push((
                    value["id"].as_str().unwrap().into(),
                    serde_json::from_str(value["value"].as_str().unwrap()).unwrap(),
                ));
            }
        }
        result
    }

    fn terminals(&self) -> Vec<Value> {
        self.app
            .events
            .lock()
            .unwrap()
            .iter()
            .filter(|event| {
                matches!(
                    event["type"].as_str(),
                    Some("turn-complete" | "turn-cancelled" | "runtime-error")
                )
            })
            .cloned()
            .collect()
    }
}

impl Drop for MockHost {
    fn drop(&mut self) {
        self.runtime.stop_session(None);
        let _ = fs::remove_file(&self.database); // Only this test's unique fixture.
        let _ = fs::remove_dir_all(&self.fixture_root); // Exact unique test directory, never a user library.
    }
}

fn assistant_stream_events(host: &MockHost) -> Vec<Value> {
    host.app.events.lock().unwrap().iter()
        .filter(|event| matches!(event["type"].as_str(), Some("assistant-delta" | "assistant-replace")))
        .cloned().collect()
}

#[test]
fn production_message_update_stream_gate_retracts_once_and_hides_tool_prose() {
    let host = MockHost::new(|_, _| panic!("This event-only test must not execute tools"));
    host.begin("stream-direct", false);
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Provisional text"}}));
    let visible = assistant_stream_events(&host);
    assert_eq!(visible.len(), 1);
    assert_eq!(visible[0]["type"], "assistant-delta");
    assert_eq!(visible[0]["delta"], "Provisional text");

    for _ in 0..2 {
        host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start"}}));
    }
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Hidden tool-process prose"}}));
    let visible = assistant_stream_events(&host);
    assert_eq!(visible.len(), 2, "repeated tool starts must retract once and suppress later process prose");
    assert_eq!(visible[1]["type"], "assistant-replace");
    assert_eq!(visible[1]["markdown"], "");
    assert!(host.terminals().is_empty(), "tool narration suppression must not end the turn");
}

#[test]
fn production_message_update_stream_gate_waits_for_verified_finalization() {
    let host = MockHost::real_rag();
    host.begin("stream-evidence", true);
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start"}}));
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Hidden before evidence"}}));
    assert!(assistant_stream_events(&host).is_empty(), "tool-first must not emit an empty retraction or process prose");

    host.request("stream-search", SEARCH_TOOL, json!({"query":"spin"}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    host.request("stream-read", READ_TOOL, json!({"paperIds":["paper1"]}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Hidden before finalization"}}));
    assert!(assistant_stream_events(&host).is_empty(), "reading alone must not release final prose");

    // The production RAG worker releases the gate; the test does not mutate it.
    host.request("stream-finalize", FINALIZE_TOOL, json!({"references":[{
        "paperId":"paper1","citationIndex":1,"role":"cited","relationSummary":"Read magnetic evidence"
    }]}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Verified abstract [1]."}}));
    let visible = assistant_stream_events(&host);
    assert_eq!(visible.len(), 1);
    assert_eq!(visible[0]["type"], "assistant-delta");
    assert_eq!(visible[0]["delta"], "Verified abstract [1].");

    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start"}}));
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Hidden after a later tool"}}));
    let visible = assistant_stream_events(&host);
    assert_eq!(visible.len(), 2, "a later tool must retract even previously released text");
    assert_eq!(visible[1]["type"], "assistant-replace");
    assert_eq!(visible[1]["markdown"], "");
    assert!(host.terminals().is_empty());
}

#[test]
fn production_message_update_stream_gate_ignores_stale_epoch_and_settled_turn() {
    let host = MockHost::new(|_, _| panic!("This event-only test must not execute tools"));
    host.begin("stream-owner", false);
    let delta = json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Owned text"}});
    {
        let mut inner = host.runtime.inner.lock().unwrap();
        handle_message_update(&host.app, &mut inner, 2, &delta);
    }
    assert!(assistant_stream_events(&host).is_empty(), "a stale process epoch must not emit text");
    host.rpc(delta.clone());
    assert_eq!(assistant_stream_events(&host).len(), 1);
    host.rpc(json!({"type":"agent_settled"}));
    let terminals = host.terminals();
    assert_eq!(terminals.len(), 1);
    host.rpc(delta);
    host.rpc(json!({"type":"message_update","assistantMessageEvent":{"type":"toolcall_start"}}));
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(assistant_stream_events(&host).len(), 1, "late events must not revive a settled turn");
    assert_eq!(host.terminals(), terminals, "the terminal event must remain exactly once");
}

fn institution_fixture(count: usize, id: &str) -> research_hotspots_core::institution_agent::FrozenInstitutionSearch {
    use research_hotspots_core::research_search::*;
    let candidates = (0..count).map(|i| serde_json::from_value(json!({"id":format!("online-{i}"),
        "title":format!("Exact online {i}"),"authors":["Fixture"],"sourceDatabase":"Fixture","sourceIds":[format!("source-{i}")],
        "providerRecordId":format!("source-{i}"),"abstractText":"Actual abstract, not full text.","recordKind":"journal-article",
        "fullTextStatus":"unknown","fullTextRoute":"browser-fallback","connectorIds":["whu-academic-discovery-v2"],
        "producerVersions":["whu-academic-discovery-v2-structured"],"fieldProvenance":{}})).unwrap()).collect();
    research_hotspots_core::institution_agent::FrozenInstitutionSearch { run: ResearchSearchRun {
        task_id:id.into(),epoch:1,sequence:1,request:LiteratureSearchRequest::whu("fixture"),status:ResearchSearchStatus::Complete,
        candidates,source_reports:vec![],truth:ResearchSearchTruth { coverage:count,records_accepted:count,records_received:count,..Default::default() },
        code:"fixture".into(),message:"fixture".into(),started_at_ms:10,updated_at_ms:20,finished_at_ms:Some(20),
    }, routes:std::collections::HashMap::new() }
}

#[test]
fn production_institution_bridge_five_searches_twelve_reads_then_verified_abstracts() {
    use research_hotspots_core::institution_agent as online;
    let host = MockHost::new(|job, turn| {
        if job.tool == online::SEARCH_TOOL {
            let result = turn.institution.as_mut().unwrap().add_search(job.request.request_id.clone(), institution_fixture(12, "online-search"))?;
            turn.retrieval_mode = Some("institution-abstract".into());
            Ok(crate::sidera_rag::SideraRagToolExecution { result })
        } else { turn.execute_institution_evidence(&job.tool, job.params.clone()) }
    });
    host.begin_institution("online-round");
    for i in 0..5 {
        host.request(&format!("online-search-{i}"), online::SEARCH_TOOL, json!({"query":format!("topic {i}")}));
        assert_eq!(host.responses(1)[0].1["ok"], true);
    }
    assert!(host.terminals().is_empty());
    host.request("online-read", online::READ_TOOL, json!({"searchId":"online-search", "candidateIds":(0..12).map(|i|format!("online-{i}")).collect::<Vec<_>>() }));
    let response = host.responses(1).remove(0).1;
    let records = response["result"]["records"].as_array().unwrap(); assert_eq!(records.len(), 12);
    let refs = records.iter().enumerate().map(|(i,r)|json!({"evidenceId":r["evidenceId"],"citationIndex":i+1,
        "role":"cited","relationSummary":"This abstract supports the stated observation; full text was not read."})).collect::<Vec<_>>();
    host.request("online-finalize", online::FINALIZE_TOOL, json!({"references":refs}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    host.rpc(json!({"type":"agent_settled"})); host.rpc(json!({"type":"agent_settled"}));
    let end = host.terminals(); assert_eq!(end.len(),1); assert_eq!(end[0]["evidenceGateStatus"], "evidence-verified");
    assert_eq!(end[0]["retrievalMode"], "institution-abstract");
    assert_eq!(end[0]["entityRefs"].as_array().unwrap().len(),12);
    assert_eq!(end[0]["entityRefs"][0]["kind"],"institution-abstract");
    assert!(end[0]["entityRefs"][0]["paperId"].is_null());
    assert_eq!(end[0]["entityRefs"][0]["institutionEvidence"]["capturedAtMs"],20);
}

#[test]
fn production_institution_scope_is_exclusive_and_never_uses_local_tools() {
    use research_hotspots_core::institution_agent as online;
    let host = MockHost::new(|_, _| panic!("Foreign scoped tools must not execute"));
    let input = SideraPiSubmitPromptInput { session_id:"session".into(),message_id:"mixed".into(),prompt:"fixture".into(),
        institution_context:Some(online::InstitutionContext{institution_id:"whu".into()}),reading_context:None,
        research_context:Some(SideraPaperResearchContext::Paper { paper_id:"paper1".into() }) };
    assert_eq!(host.runtime.submit_prompt(&host.app,input).unwrap_err(), "SIDERA_RESEARCH_SCOPE_CONFLICT");
    host.begin_institution("online");
    {
        let inner = host.runtime.inner.lock().unwrap(); let turn = inner.process.as_ref().unwrap().active_turn.as_ref().unwrap();
        assert!(turn.rag.allows_tool(online::SEARCH_TOOL)); assert!(!turn.rag.allows_tool(SEARCH_TOOL));
        assert!(!turn.rag.allows_tool("sidera_fetch_url"));
        let owner = turn.rag.institution.as_ref().unwrap().owner.as_ref().unwrap();
        assert_eq!(owner.conversation_id,"session"); assert_eq!(owner.message_id,"online"); assert_eq!(owner.epoch,1);
    }
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals()[0]["evidenceGateStatus"], "invalid");
}

#[test]
fn production_institution_auth_pauses_same_turn_but_stop_never_waits_for_login() {
    let host = MockHost::new(|_,_| panic!("No tool work in clock fixture")); host.begin_institution("online");
    let (start,clock) = {
        let inner=host.runtime.inner.lock().unwrap(); let turn=inner.process.as_ref().unwrap().active_turn.as_ref().unwrap();
        (turn.started_at,turn.auth_clock.clone())
    };
    clock.set_waiting_at(true,start+Duration::from_secs(80));
    {
        let mut inner=host.runtime.inner.lock().unwrap();
        assert!(runtime_watchdog_tick(&host.app,&mut inner,1,start+Duration::from_secs(1_000)));
    }
    assert!(host.terminals().is_empty());
    clock.set_waiting_at(false,start+Duration::from_secs(1_000));
    {
        let mut inner=host.runtime.inner.lock().unwrap();
        assert!(runtime_watchdog_tick(&host.app,&mut inner,1,start+Duration::from_secs(1_099)));
        assert!(runtime_watchdog_tick(&host.app,&mut inner,1,start+Duration::from_secs(1_100)));
    }
    assert_eq!(host.terminals().len(),1); assert_eq!(host.terminals()[0]["code"],"SIDERA_PI_INSTITUTION_TURN_TIMEOUT");
    host.rpc(json!({"type":"agent_settled"}));
    // Model the user's explicit fresh-session recovery, not automatic question replay.
    host.runtime.inner.lock().unwrap().process.as_mut().unwrap().blocked = false;
    host.begin_institution("online-again");
    {
        let inner=host.runtime.inner.lock().unwrap(); let turn=inner.process.as_ref().unwrap().active_turn.as_ref().unwrap();
        turn.auth_clock.set_waiting_at(true,Instant::now());
    }
    let now=Instant::now(); host.runtime.abort_turn(SideraPiAbortTurnInput{session_id:"session".into(),message_id:"online-again".into()}).unwrap();
    assert!(now.elapsed()<Duration::from_secs(2)); assert_eq!(host.terminals().len(),2);
    assert_eq!(host.terminals()[1]["type"],"turn-cancelled");
}

#[test]
fn production_institution_busy_failure_and_unread_abstracts_end_explicitly() {
    use research_hotspots_core::institution_agent as online;
    let busy=MockHost::new(|_,_|Err("SIDERA_INSTITUTION_AGENT_BUSY".into())); busy.begin_institution("busy");
    busy.request("busy-search",online::SEARCH_TOOL,json!({"query":"fixture"})); busy.responses(1);
    assert_eq!(busy.terminals()[0]["code"],"SIDERA_INSTITUTION_AGENT_BUSY");
    busy.rpc(json!({"type":"agent_settled"})); assert_eq!(busy.terminals().len(),1);
    let unread=MockHost::new(|_,turn|Ok(crate::sidera_rag::SideraRagToolExecution { result:turn.institution.as_mut().unwrap()
        .add_search("r".into(),institution_fixture(1,"search")).unwrap() }));
    unread.begin_institution("unread"); unread.request("search",online::SEARCH_TOOL,json!({"query":"fixture"})); unread.responses(1);
    unread.rpc(json!({"type":"agent_settled"}));
    assert_eq!(unread.terminals()[0]["evidenceGateStatus"],"invalid");
    assert!(unread.terminals()[0]["entityRefs"].as_array().unwrap().is_empty());
}

#[test]
fn production_institution_prompt_and_new_turn_do_not_inherit_previous_auth_failure() {
    use research_hotspots_core::institution_agent as online;
    let host = MockHost::new(|job, turn| {
        if job.params["query"] == "fail-first" { return Err("SIDERA_INSTITUTION_AUTH_PARENT_VERIFY_TIMEOUT".into()); }
        let result = turn.institution.as_mut().unwrap().add_search("new-request".into(), institution_fixture(1, "fresh-search"))?;
        Ok(crate::sidera_rag::SideraRagToolExecution { result })
    });
    host.begin_institution("old-turn");
    host.request("old-search", online::SEARCH_TOOL, json!({"query":"fail-first"}));
    host.responses(1);
    assert_eq!(host.terminals()[0]["code"], "SIDERA_INSTITUTION_AUTH_PARENT_VERIFY_TIMEOUT");
    host.rpc(json!({"type":"agent_settled"}));
    host.runtime.inner.lock().unwrap().process.as_mut().unwrap().blocked = false;
    host.begin_institution("new-turn");
    {
        let inner = host.runtime.inner.lock().unwrap();
        let turn = inner.process.as_ref().unwrap().active_turn.as_ref().unwrap().rag.institution.as_ref().unwrap();
        let prompt = institution_scoped_prompt("测试连接", turn);
        assert!(prompt.starts_with("测试连接"));
        let state = prompt.split("[SIDERA_INSTITUTION_TURN_STATE_JSON: ").nth(1).unwrap().trim_end_matches(']');
        let state: Value = serde_json::from_str(state).unwrap();
        assert_eq!(state["messageId"], "new-turn"); assert_eq!(state["freshSearchStatus"], "not-requested");
        assert!(prompt.contains("For a current connection test, run a new search in this turn"));
        assert!(prompt.contains("A previously failed or completed turn cannot resume"));
        assert!(!prompt.contains("old-turn") && !prompt.contains("PARENT_VERIFY_TIMEOUT"));
    }
    host.request("fresh-search", online::SEARCH_TOOL, json!({"query":"fresh"}));
    let result = host.responses(1).remove(0).1;
    assert_eq!(result["result"]["turnContext"]["messageId"], "new-turn");
    assert_eq!(result["result"]["turnContext"]["freshSearchStatus"], "completed");
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn production_institution_statistics_preserve_partial_results_and_exact_counts() {
    use research_hotspots_core::{institution_agent as online, research_search::*};
    let host = MockHost::new(|_, turn| {
        let mut search = institution_fixture(40, "current-search");
        search.run.status = ResearchSearchStatus::Partial;
        search.run.truth = ResearchSearchTruth { result_limit:40, limit_reached:true, target_reached:true,
            has_more:Some(true), pages_scanned:9, records_received:90, records_accepted:49, coverage:23,
            total_hits:Some(577261), completion_reason:ResearchSearchCompletionReason::ResultLimit, ..Default::default() };
        let result = turn.institution.as_mut().unwrap().add_search("request".into(), search)?;
        Ok(crate::sidera_rag::SideraRagToolExecution { result })
    });
    host.begin_institution("statistics-turn");
    {
        let inner = host.runtime.inner.lock().unwrap();
        let turn = inner.process.as_ref().unwrap().active_turn.as_ref().unwrap().rag.institution.as_ref().unwrap();
        let prompt = institution_scoped_prompt("fixture question", turn);
        assert!(prompt.contains(online::SEARCH_STATISTICS_GUIDANCE));
        assert!(prompt.contains("Ignore local-paper three-search/six-paper quotas"));
    }
    host.request("statistics", online::SEARCH_TOOL, json!({"query":"fixture", "resultLimit":40}));
    let response = host.responses(1).remove(0).1;
    assert_eq!(response["ok"], true);
    let result = &response["result"];
    assert_eq!(result["status"], "partial");
    assert_eq!(result["statistics"]["executionStatus"], "finished");
    assert_eq!(result["statistics"]["resultStatus"], "partial");
    assert_eq!(result["statistics"]["topicCoveragePercent"], Value::Null);
    assert_eq!(result["truth"]["distinctProviderCount"], 23);
    assert_eq!(result["truth"]["recordsAcceptedBeforeMergeAndDisplayLimit"], 49);
    assert_eq!(result["truth"]["returnedCandidateCount"], 40);
    assert_eq!(result["truth"]["recordsReceived"], 90);
    assert_eq!(result["truth"]["hasMore"], true);
    assert!(result["truth"].get("coverage").is_none());
    assert_eq!(result["turnContext"]["messageId"], "statistics-turn");
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals().len(), 1);
    assert_eq!(host.terminals()[0]["evidenceGateStatus"], "invalid");
}

#[test]
fn production_saved_abstract_read_and_finalize_never_report_a_fresh_search() {
    use research_hotspots_core::institution_agent as online;
    let host = MockHost::new(|job, turn| turn.execute_institution_evidence(&job.tool, job.params.clone()));
    host.begin_institution("history-reading-turn");
    let evidence = institution_fixture(1, "old-search").abstract_evidence("online-0").unwrap();
    {
        let mut inner = host.runtime.inner.lock().unwrap();
        let turn = inner.process.as_mut().unwrap().active_turn.as_mut().unwrap().rag.institution.as_mut().unwrap();
        turn.historical.insert(evidence.id.clone(), evidence.clone());
    }
    host.request("history-read", online::READ_TOOL, json!({"evidenceIds":[evidence.id]}));
    let read = host.responses(1).remove(0).1;
    assert_eq!(read["result"]["turnContext"]["freshSearchStatus"], "not-requested");
    assert_eq!(read["result"]["records"][0]["evidenceOrigin"], "historical-snapshot");
    assert_eq!(read["result"]["records"][0]["capturedAtMs"], 20);
    host.request("history-finalize", online::FINALIZE_TOOL, json!({"references":[{
        "evidenceId":evidence.id,"citationIndex":1,"role":"cited","relationSummary":"Historical abstract, not a connection test."}]}));
    let finalized = host.responses(1).remove(0).1;
    assert_eq!(finalized["result"]["turnContext"]["messageId"], "history-reading-turn");
    assert_eq!(finalized["result"]["turnContext"]["freshSearchStatus"], "not-requested");
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals()[0]["entityRefs"][0]["institutionEvidence"]["searchId"], "old-search");
}

#[test]
fn production_institution_mixed_previous_candidate_and_saved_abstracts_complete_in_same_turn() {
    use research_hotspots_core::institution_agent as online;
    let mut previous = institution_fixture(3,"previous-search");
    previous.run.candidates[2].abstract_text = None;
    let first = previous.abstract_evidence("online-0").unwrap();
    let second = previous.abstract_evidence("online-1").unwrap();
    let first_bytes = serde_json::to_vec(&first).unwrap();
    let host = MockHost::new(move |job, turn| {
        turn.execute_institution_evidence_with_snapshot(&job.tool,job.params.clone(),|owner,id| {
            assert_eq!(id,"previous-search");
            let mut old_owner=owner.clone(); old_owner.message_id="previous-turn".into(); old_owner.revision=0;
            Ok((old_owner,previous.clone()))
        })
    });
    host.begin_institution("mixed-history");
    {
        let mut inner=host.runtime.inner.lock().unwrap();
        let turn=inner.process.as_mut().unwrap().active_turn.as_mut().unwrap().rag.institution.as_mut().unwrap();
        turn.historical.insert(first.id.clone(),first.clone()); turn.historical.insert(second.id.clone(),second.clone());
    }
    host.request("mixed-read",online::READ_TOOL,json!({"searchId":"previous-search", "candidateIds":["online-2"],
        "evidenceIds":[first.id,second.id]}));
    let read=host.responses(1).remove(0).1;
    assert_eq!(read["ok"],true); assert_eq!(read["result"]["metadataOnlyIds"],json!(["online-2"]));
    assert_eq!(read["result"]["records"].as_array().unwrap().len(),2);
    assert_eq!(read["result"]["turnContext"]["freshSearchCount"],0);
    assert_eq!(read["result"]["turnContext"]["freshSearchStatus"],"not-requested");
    for record in read["result"]["records"].as_array().unwrap() {
        assert_eq!(record["evidenceOrigin"],"historical-snapshot"); assert_eq!(record["capturedAtMs"],20);
    }
    let refs=vec![(&first,1),(&second,2)].into_iter().map(|(e,i)|json!({"evidenceId":e.id,"citationIndex":i,
        "role":"discussed","relationSummary":"Saved abstract reread in this turn, not full text."})).collect::<Vec<_>>();
    host.request("mixed-finalize",online::FINALIZE_TOOL,json!({"references":refs}));
    assert_eq!(host.responses(1)[0].1["ok"],true);
    host.rpc(json!({"type":"agent_settled"}));
    let terminals=host.terminals(); assert_eq!(terminals.len(),1);
    assert_eq!(terminals[0]["evidenceGateStatus"],"evidence-verified");
    let saved:online::InstitutionAbstractEvidence=serde_json::from_value(terminals[0]["entityRefs"][0]["institutionEvidence"].clone()).unwrap();
    assert_eq!(serde_json::to_vec(&saved).unwrap(),first_bytes);
}

#[test]
fn production_institution_recoverable_read_and_finalize_errors_allow_correction_without_resubmit() {
    use research_hotspots_core::institution_agent as online;
    let host=MockHost::new(|job,turn|turn.execute_institution_evidence_with_snapshot(&job.tool,job.params.clone(),
        |_,_|Err("SIDERA_INSTITUTION_AGENT_SNAPSHOT_STALE".into())));
    host.begin_institution("correct-in-place");
    let evidence=institution_fixture(1,"saved-search").abstract_evidence("online-0").unwrap();
    {
        let mut inner=host.runtime.inner.lock().unwrap();
        inner.process.as_mut().unwrap().active_turn.as_mut().unwrap().rag.institution.as_mut().unwrap()
            .historical.insert(evidence.id.clone(),evidence.clone());
    }
    host.request("stale",online::READ_TOOL,json!({"searchId":"missing", "candidateIds":["metadata"],"evidenceIds":[evidence.id]}));
    let failure=host.responses(1).remove(0).1;
    assert_eq!(failure["ok"],false); assert_eq!(failure["error"],"SIDERA_INSTITUTION_AGENT_SNAPSHOT_STALE");
    assert_eq!(failure["recovery"]["retryable"],true);
    assert!(failure["recovery"]["instruction"].as_str().unwrap().contains("saved evidenceIds separately"));
    assert!(host.terminals().is_empty());
    host.rpc(json!({"type":"tool_execution_end","toolName":online::READ_TOOL,"toolCallId":"stale","isError":true}));
    let refs=json!({"references":[{"evidenceId":evidence.id,"citationIndex":1,"role":"cited","relationSummary":"Exact saved abstract."}]});
    host.request("not-read-yet",online::FINALIZE_TOOL,refs.clone());
    let failure=host.responses(1).remove(0).1;
    assert_eq!(failure["error"],"SIDERA_INSTITUTION_AGENT_REFERENCE_NOT_READ");
    assert_eq!(failure["recovery"]["retryable"],true); assert!(host.terminals().is_empty());
    host.rpc(json!({"type":"tool_execution_end","toolName":online::FINALIZE_TOOL,"toolCallId":"not-read-yet","isError":true}));
    host.request("corrected-read",online::READ_TOOL,json!({"evidenceIds":[evidence.id]}));
    assert_eq!(host.responses(1)[0].1["ok"],true);
    host.request("corrected-finalize",online::FINALIZE_TOOL,refs);
    assert_eq!(host.responses(1)[0].1["ok"],true);
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals().len(),1); assert_eq!(host.terminals()[0]["evidenceGateStatus"],"evidence-verified");
    assert_eq!(host.terminals()[0]["messageId"],"correct-in-place");
}

#[test]
fn production_institution_read_integrity_ownership_auth_and_timeout_errors_still_terminate() {
    use research_hotspots_core::institution_agent as online;
    for code in ["SIDERA_INSTITUTION_AGENT_OWNER_MISMATCH","SIDERA_INSTITUTION_ABSTRACT_SNAPSHOT_INVALID",
        "SIDERA_RESEARCH_SEARCH_AUTH_FAILED","SIDERA_PI_LOCAL_TOOL_TIMEOUT"] {
        let host=MockHost::new(move |_,_|Err(code.into())); host.begin_institution("terminal");
        host.request("fatal-read",online::READ_TOOL,json!({"evidenceIds":["fixture"]})); host.responses(1);
        assert_eq!(host.terminals().len(),1); assert_eq!(host.terminals()[0]["code"],code);
        host.rpc(json!({"type":"agent_settled"})); assert_eq!(host.terminals().len(),1);
    }
}

#[test]
fn production_institution_can_stop_after_recoverable_error_then_start_manual_next_turn() {
    use research_hotspots_core::institution_agent as online;
    let host=MockHost::new(|job,turn|turn.execute_institution_evidence(&job.tool,job.params.clone()));
    host.begin_institution("stop-recovery");
    host.request("missing",online::READ_TOOL,json!({"evidenceIds":["unavailable"]}));
    assert_eq!(host.responses(1)[0].1["recovery"]["retryable"],true); assert!(host.terminals().is_empty());
    host.runtime.abort_turn(SideraPiAbortTurnInput{session_id:"session".into(),message_id:"stop-recovery".into()}).unwrap();
    assert_eq!(host.terminals().len(),1); assert_eq!(host.terminals()[0]["type"],"turn-cancelled");
    host.rpc(json!({"type":"agent_settled"}));
    // Cancellation intentionally fences the draining process. The real UI
    // calls start_session before each explicitly submitted question; that
    // creates a fresh process rather than reusing a blocked agent loop.
    assert_eq!(host.runtime.status().phase,"error");
    assert_eq!(host.runtime.submit_prompt(&host.app,SideraPiSubmitPromptInput {
        session_id:"session".into(),message_id:"must-not-reuse-cancelled-loop".into(),prompt:"fixture".into(),
        reading_context:None,research_context:None,
        institution_context:Some(online::InstitutionContext{institution_id:"whu".into()}),
    }).unwrap_err(),"SIDERA_PI_RUNTIME_UNAVAILABLE");
    // This no-provider echo harness models only the explicit renewal gate,
    // as the existing authentication recovery test does. It does not claim
    // to exercise a real Pi child replacement or native manual resend.
    host.runtime.inner.lock().unwrap().process.as_mut().unwrap().blocked=false;
    host.begin_institution("manual-next-turn");
    let evidence=institution_fixture(1,"saved").abstract_evidence("online-0").unwrap();
    {
        let mut inner=host.runtime.inner.lock().unwrap();
        inner.process.as_mut().unwrap().active_turn.as_mut().unwrap().rag.institution.as_mut().unwrap()
            .historical.insert(evidence.id.clone(),evidence.clone());
    }
    host.request("read-next",online::READ_TOOL,json!({"evidenceIds":[evidence.id]}));
    let read=host.responses(1).remove(0).1; assert_eq!(read["ok"],true);
    assert_eq!(read["result"]["turnContext"]["messageId"],"manual-next-turn");
    host.runtime.abort_turn(SideraPiAbortTurnInput{session_id:"session".into(),message_id:"manual-next-turn".into()}).unwrap();
    assert_eq!(host.terminals().len(),2);
}

#[test]
fn production_document_prompt_supplies_position_guidance_without_rewriting_the_question() {
    let scope = SideraReadingContextScope {
        kind: research_hotspots_core::document_agent::SideraReadingContextKind::CurrentPage,
        paper_id: "paper".into(), document_version_id: "version".into(),
        page_index: Some(1), anchor: None,
    };
    let question = "请总结本页；文中 Header 一词不表示页眉。";
    let prompt = document_scoped_prompt(question, &scope);
    assert!(prompt.starts_with(question));
    assert!(prompt.contains("SIDERA_READING_CONTEXT: current-page"));
    assert!(prompt.contains(DOCUMENT_PAGE_REGION_GUIDANCE));
    assert!(prompt.contains("no eight-fragment or fixed tool-call quota"));
    assert!(prompt.contains("mixed, unknown or missing"));
    assert!(prompt.contains("answer prose and relationSummary"));
    assert!(prompt.contains("never call a footer passage a header"));
    assert_eq!(scope.page_index, Some(1));
}

#[test]
fn production_document_bridge_eight_plus_one_reads_and_cites_without_early_termination() {
    let text = "evidence ".repeat(960);
    let (root, scope) = crate::sidera_rag::document_agent_page_fixture(&text);
    let host = MockHost::real_rag();
    host.begin_document("document-round", &root, scope);
    host.request(
        "search1",
        DOCUMENT_SEARCH_TOOL,
        json!({"query":"总结当前页","limit":8}),
    );
    host.request(
        "search2",
        DOCUMENT_SEARCH_TOOL,
        json!({"query":"总结当前页","limit":9}),
    );
    let replies = host.responses(2);
    assert!(replies.iter().all(|(_, value)| value["ok"] == true));
    let hits = replies[1].1["result"]["hits"].as_array().unwrap();
    assert_eq!(hits.len(), 9);
    assert!(hits.iter().all(|hit| hit["pageRegion"] == "body"
        && hit["pageRegionBasis"] == "normalized-page-rects"));
    assert!(hits.iter().all(|hit| hit["pageIndex"] == 0 && hit["pageNumber"] == 1));
    assert_eq!(replies[1].1["result"]["layoutGuidance"], DOCUMENT_PAGE_REGION_GUIDANCE);
    let ids = hits
        .iter()
        .map(|hit| hit["segmentId"].as_str().unwrap().to_string())
        .collect::<Vec<_>>();
    host.request("read8", DOCUMENT_READ_TOOL, json!({"segmentIds":ids[..8]}));
    let first = host.responses(1);
    assert_eq!(first[0].1["result"]["layoutGuidance"], DOCUMENT_PAGE_REGION_GUIDANCE);
    assert!(first[0].1["result"]["segments"].as_array().unwrap().iter()
        .all(|segment| segment["pageRegion"] == "body"));
    assert_eq!(
        first[0].1["result"]["segments"].as_array().unwrap().len(),
        8
    );
    assert_eq!(
        first[0].1["result"]["remainingBudget"]["document"]["scopeFullyRead"],
        false
    );
    assert!(!host
        .wire
        .lock()
        .unwrap()
        .iter()
        .any(|value| value["id"] == "evidence-steer-1"));
    host.request("read9", DOCUMENT_READ_TOOL, json!({"segmentIds":[ids[8]]}));
    let ninth = host.responses(1);
    assert_eq!(ninth[0].1["ok"], true);
    assert_eq!(
        ninth[0].1["result"]["remainingBudget"]["document"]["scopeFullyRead"],
        true
    );
    // A third read and fourth search are valid, not inherited paper quotas.
    host.request("reread", DOCUMENT_READ_TOOL, json!({"segmentIds":[ids[0]]}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    for number in 3..=4 {
        host.request(
            &format!("search{number}"),
            DOCUMENT_SEARCH_TOOL,
            json!({"query":"总结当前页","limit":9}),
        );
        assert_eq!(host.responses(1)[0].1["ok"], true);
    }
    assert!(host.terminals().is_empty());
    let refs = ids
        .iter()
        .enumerate()
        .map(|(index, id)| {
            json!({"segmentId":id,"citationIndex":index+1,
        "role":"cited","relationSummary":"native page evidence"})
        })
        .collect::<Vec<_>>();
    host.request(
        "finalize",
        DOCUMENT_FINALIZE_TOOL,
        json!({"references":refs}),
    );
    let finalized = host.responses(1).remove(0).1;
    assert_eq!(finalized["result"]["accepted"], 9);
    for (index, reference) in finalized["result"]["references"].as_array().unwrap().iter().enumerate() {
        assert_eq!(reference["marker"], format!("[{}]", index + 1));
        assert_eq!(reference["segmentId"], ids[index]);
        assert_eq!(reference["pageNumber"], 1);
        assert!(reference.get("anchor").is_none());
        assert!(reference["quote"].as_str().is_some_and(|quote| !quote.is_empty()));
    }
    host.rpc(json!({"type":"agent_settled"}));
    host.rpc(json!({"type":"agent_settled"}));
    let end = host.terminals();
    assert_eq!(end.len(), 1);
    assert_eq!(end[0]["evidenceGateStatus"], "evidence-verified");
    assert_eq!(end[0]["entityRefs"].as_array().unwrap().len(), 9);
    assert!(end[0]["entityRefs"]
        .as_array()
        .unwrap()
        .iter()
        .all(|reference| reference["pageIndex"] == 0));
    drop(host);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn production_document_bridge_text_budget_is_recoverable_and_steers_once() {
    let (root, scope) = crate::sidera_rag::document_agent_page_fixture(&"evidence ".repeat(4_500));
    let host = MockHost::real_rag();
    host.begin_document("document-round", &root, scope);
    host.request(
        "search",
        DOCUMENT_SEARCH_TOOL,
        json!({"query":"总结当前页","limit":100}),
    );
    let replies = host.responses(1);
    let ids = replies[0].1["result"]["hits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|hit| hit["segmentId"].as_str().unwrap().to_string())
        .collect::<Vec<_>>();
    host.request("read", DOCUMENT_READ_TOOL, json!({"segmentIds":ids}));
    let replies = host.responses(1);
    let result = &replies[0].1["result"];
    assert_eq!(replies[0].1["ok"], true);
    assert_eq!(result["status"], "document-text-budget-exhausted");
    assert_eq!(result["recoverable"], true);
    assert_eq!(
        result["remainingBudget"]["document"]["scopeFullyRead"],
        false
    );
    let unread = result["unreadSegmentIds"].clone();
    let read_id = result["segments"][0]["segmentId"]
        .as_str()
        .unwrap()
        .to_string();
    host.request(
        "read-again",
        DOCUMENT_READ_TOOL,
        json!({"segmentIds":unread}),
    );
    assert_eq!(host.responses(1)[0].1["result"]["recoverable"], true);
    assert!(host.terminals().is_empty());
    host.request("finalize", DOCUMENT_FINALIZE_TOOL, json!({"references":[{
        "segmentId":read_id,"citationIndex":1,"role":"cited","relationSummary":"only read passages support this partial answer"
    }]}));
    assert_eq!(host.responses(1)[0].1["result"]["accepted"], 1);
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals().len(), 1);
    assert_eq!(
        host.terminals()[0]["evidenceGateStatus"],
        "evidence-verified"
    );
    assert_eq!(
        host.wire
            .lock()
            .unwrap()
            .iter()
            .filter(|value| value["id"] == "budget-steer-1")
            .count(),
        1
    );
    assert!(host
        .app
        .events
        .lock()
        .unwrap()
        .iter()
        .any(|event| event["stage"] == "summarizing-existing-evidence"));
    drop(host);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn production_bridge_two_searches_then_three_still_reads_verifies_and_settles() {
    let host = MockHost::real_rag();
    host.begin("round1", true);
    for id in ["s1", "s2"] {
        host.request(id, SEARCH_TOOL, json!({"query":"spin"}));
    }
    assert!(host
        .responses(2)
        .iter()
        .all(|(_, value)| value["ok"] == true));
    for id in ["s3", "s4", "s5"] {
        host.request(id, SEARCH_TOOL, json!({"query":"spin"}));
    }
    let replies = host.responses(3);
    assert_eq!(
        replies
            .iter()
            .filter(
                |(_, value)| value.pointer("/result/status").and_then(Value::as_str)
                    == Some("search-budget-exhausted")
            )
            .count(),
        2
    );
    assert!(host.terminals().is_empty());
    host.request("read", READ_TOOL, json!({"paperIds":["paper1"]}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    host.request("verify", FINALIZE_TOOL, json!({"references":[{"paperId":"paper1","citationIndex":1,"role":"cited","relationSummary":"Read magnetic evidence"}]}));
    assert_eq!(host.responses(1)[0].1["ok"], true);
    host.rpc(json!({"type":"agent_settled"}));
    host.rpc(json!({"type":"agent_settled"}));
    let end = host.terminals();
    assert_eq!(end.len(), 1);
    assert_eq!(end[0]["evidenceGateStatus"], "evidence-verified");
    assert_eq!(end[0]["entityRefs"][0]["entityId"], "paper1");
    assert_eq!(
        host.wire
            .lock()
            .unwrap()
            .iter()
            .filter(|value| value["id"] == "budget-steer-1")
            .count(),
        1
    );
    assert_eq!(
        host.app
            .events
            .lock()
            .unwrap()
            .iter()
            .filter(|event| event["stage"] == "summarizing-existing-evidence")
            .count(),
        2
    );
}

#[test]
fn production_bridge_repeated_overflow_has_one_terminal_and_all_responses() {
    let host = MockHost::real_rag();
    host.begin("round1", true);
    for n in 0..6 {
        host.request(&format!("s{n}"), SEARCH_TOOL, json!({"query":"spin"}));
        host.responses(1);
    }
    assert_eq!(host.terminals().len(), 1);
    assert_eq!(
        host.terminals()[0]["code"],
        "SIDERA_RAG_SEARCH_REJECTION_LIMIT_EXCEEDED"
    );
    host.editor("s5", SEARCH_TOOL, json!({"query":"spin"}));
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn production_stop_is_immediate_cancels_queue_and_rejects_late_editor() {
    let (started_tx, started_rx) = mpsc::channel();
    let release = Arc::new(AtomicBool::new(false));
    let released = release.clone();
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let host = MockHost::new(move |_, _| {
        counted.fetch_add(1, Ordering::SeqCst);
        started_tx.send(()).unwrap();
        while !released.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        Ok(crate::sidera_rag::SideraRagToolExecution {
            result: json!({"late":true}),
        })
    });
    host.begin("round1", true);
    host.request("s1", SEARCH_TOOL, json!({"query":"spin"}));
    started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
    host.request("s2", SEARCH_TOOL, json!({"query":"spin"}));
    let begin = Instant::now();
    host.runtime
        .abort_turn(SideraPiAbortTurnInput {
            session_id: "session".into(),
            message_id: "round1".into(),
        })
        .unwrap();
    assert!(begin.elapsed() < Duration::from_secs(2));
    assert_eq!(host.terminals().len(), 1);
    assert_eq!(host.terminals()[0]["type"], "turn-cancelled");
    assert!(host
        .responses(2)
        .iter()
        .all(|(_, value)| value["error"] == "SIDERA_PI_TOOL_CANCELLED"));
    host.rpc(json!({"type":"tool_execution_start","toolName":SEARCH_TOOL,"toolCallId":"late"}));
    host.editor("late", SEARCH_TOOL, json!({"query":"spin"}));
    assert_eq!(host.responses(1)[0].1["error"], "SIDERA_PI_TOOL_CANCELLED");
    release.store(true, Ordering::Release);
    host.rpc(json!({"type":"agent_settled"}));
    thread::sleep(Duration::from_millis(20));
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn controlled_deadlines_do_not_renew_and_force_reap_only_owned_child() {
    let host = MockHost::real_rag();
    host.begin("round1", true);
    let mut inner = host.runtime.inner.lock().unwrap();
    let start = inner
        .process
        .as_ref()
        .unwrap()
        .active_turn
        .as_ref()
        .unwrap()
        .started_at;
    assert!(runtime_watchdog_tick(
        &host.app,
        &mut inner,
        1,
        start + Duration::from_secs(179)
    ));
    assert!(runtime_watchdog_tick(
        &host.app,
        &mut inner,
        1,
        start + Duration::from_secs(180)
    ));
    assert_eq!(host.terminals()[0]["code"], "SIDERA_PI_TURN_TIMEOUT");
    assert!(!runtime_watchdog_tick(
        &host.app,
        &mut inner,
        1,
        start + Duration::from_secs(183)
    ));
    assert_eq!(inner.epoch, 2);
    assert!(!inner.process.as_ref().unwrap().alive);
    drop(inner);
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn never_returning_tool_times_out_including_queue_and_late_completion_cannot_change_new_round() {
    let (started_tx, started_rx) = mpsc::channel();
    let (done_tx, done_rx) = mpsc::channel();
    let release = Arc::new(AtomicBool::new(false));
    let released = release.clone();
    let host = MockHost::new(move |_, _| {
        started_tx.send(()).unwrap();
        while !released.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        done_tx.send(()).unwrap();
        Ok(crate::sidera_rag::SideraRagToolExecution {
            result: json!({"late":true}),
        })
    });
    host.begin("round1", true);
    host.request("s1", SEARCH_TOOL, json!({"query":"spin"}));
    started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
    {
        let mut inner = host.runtime.inner.lock().unwrap();
        runtime_watchdog_tick(
            &host.app,
            &mut inner,
            1,
            Instant::now() + Duration::from_secs(60),
        );
    }
    assert_eq!(host.terminals()[0]["code"], "SIDERA_PI_LOCAL_TOOL_TIMEOUT");
    host.responses(1);
    host.rpc(json!({"type":"agent_settled"}));
    // Explicit user-driven recovery is modeled here, never an automatic replay.
    host.runtime
        .inner
        .lock()
        .unwrap()
        .process
        .as_mut()
        .unwrap()
        .blocked = false;
    host.begin("round2", false);
    release.store(true, Ordering::Release);
    done_rx.recv_timeout(Duration::from_secs(2)).unwrap();
    thread::sleep(Duration::from_millis(20));
    let inner = host.runtime.inner.lock().unwrap();
    let turn = inner
        .process
        .as_ref()
        .unwrap()
        .active_turn
        .as_ref()
        .unwrap();
    assert_eq!(turn.message_id, "round2");
    assert!(!turn.terminal_emitted);
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn response_failure_and_missing_end_are_terminal_not_permanent_generating() {
    let host = MockHost::real_rag();
    host.begin("round1", true);
    {
        let mut inner = host.runtime.inner.lock().unwrap();
        let process = inner.process.as_mut().unwrap();
        process.child.kill().unwrap();
        process.child.wait().unwrap();
    }
    host.request("s1", SEARCH_TOOL, json!({"query":"spin"}));
    let deadline = Instant::now() + Duration::from_secs(2);
    while host.terminals().is_empty() && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(
        host.terminals()[0]["code"],
        "SIDERA_PI_TOOL_RESPONSE_FAILED"
    );
    host.rpc(json!({"type":"agent_settled"}));
    assert_eq!(host.terminals().len(), 1);
}

#[test]
fn approval_wait_has_no_automatic_evidence_deadline_and_remains_explicit() {
    let host = MockHost::real_rag();
    host.begin("round1", false);
    // A general turn may have used RAG before requesting approval. Even then
    // user approval waiting must not be covered by the evidence deadline.
    host.runtime
        .inner
        .lock()
        .unwrap()
        .process
        .as_mut()
        .unwrap()
        .active_turn
        .as_mut()
        .unwrap()
        .scoped_timeout = true;
    host.request(
        "write",
        "sidera_write_file",
        json!({"path":"test-must-not-be-written.txt","content":"no"}),
    );
    {
        let mut inner = host.runtime.inner.lock().unwrap();
        assert!(inner.pending_approval.is_some());
        assert!(runtime_watchdog_tick(
            &host.app,
            &mut inner,
            1,
            Instant::now() + Duration::from_secs(600)
        ));
    }
    assert!(host.terminals().is_empty());
    let approval_id = host
        .runtime
        .inner
        .lock()
        .unwrap()
        .pending_approval
        .as_ref()
        .unwrap()
        .request
        .approval_id
        .clone();
    host.runtime
        .decide_tool_approval(
            &host.app,
            SideraToolApprovalDecisionInput {
                approval_id,
                decision: "rejected".into(),
            },
        )
        .unwrap();
    assert_eq!(
        host.responses(1)[0].1["error"],
        "SIDERA_TOOL_REJECTED_BY_USER"
    );
}

#[test]
fn bounded_production_queue_replies_to_overflow_and_cancels_every_admitted_request() {
    let (started_tx, started_rx) = mpsc::channel();
    let release = Arc::new(AtomicBool::new(false));
    let released = release.clone();
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let host = MockHost::new(move |_, _| {
        counted.fetch_add(1, Ordering::SeqCst);
        started_tx.send(()).unwrap();
        while !released.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        Ok(crate::sidera_rag::SideraRagToolExecution { result: json!({}) })
    });
    host.begin("round1", true);
    host.request("s0", SEARCH_TOOL, json!({"query":"spin"}));
    started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
    for id in 1..=RAG_QUEUE_CAPACITY {
        host.request(&format!("s{id}"), SEARCH_TOOL, json!({"query":"spin"}));
    }
    let responses = host.responses(RAG_QUEUE_CAPACITY + 1);
    let ids = responses.iter().map(|(id, _)| id).collect::<HashSet<_>>();
    assert_eq!(ids.len(), RAG_QUEUE_CAPACITY + 1);
    assert_eq!(host.terminals().len(), 1);
    assert_eq!(host.terminals()[0]["code"], "SIDERA_PI_TOOL_QUEUE_FULL");
    release.store(true, Ordering::Release);
    thread::sleep(Duration::from_millis(20));
    assert_eq!(calls.load(Ordering::SeqCst), 1);
}

#[test]
fn unfinished_tools_cannot_be_marked_complete_when_model_end_arrives() {
    let (started_tx, started_rx) = mpsc::channel();
    let release = Arc::new(AtomicBool::new(false));
    let released = release.clone();
    let host = MockHost::new(move |_, _| {
        started_tx.send(()).unwrap();
        while !released.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        Ok(crate::sidera_rag::SideraRagToolExecution { result: json!({}) })
    });
    host.begin("round1", true);
    host.request("s1", SEARCH_TOOL, json!({"query":"spin"}));
    started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
    host.rpc(json!({"type":"agent_settled"}));
    host.responses(1);
    release.store(true, Ordering::Release);
    assert_eq!(host.terminals().len(), 1);
    assert_eq!(
        host.terminals()[0]["code"],
        "SIDERA_PI_TOOL_RESPONSE_MISSING"
    );
}

#[test]
fn older_retired_requests_and_duplicate_responses_do_not_pollute_later_turns() {
    let host = MockHost::real_rag();
    for number in 1..=2 {
        host.begin(&format!("round{number}"), true);
        host.request(
            &format!("s{number}"),
            SEARCH_TOOL,
            json!({"query":"missing-term"}),
        );
        host.responses(1);
        host.rpc(json!({"type":"agent_settled"}));
    }
    host.begin("round3", true);
    host.rpc(json!({"type":"tool_execution_end","toolName":SEARCH_TOOL,"toolCallId":"s1"}));
    host.editor("s1", SEARCH_TOOL, json!({"query":"spin"})); // same request ID: already answered
    host.rpc(json!({"type":"extension_ui_request","method":"editor","id":"late-new-request-id",
        "title":"SIDERA_TOOL_BRIDGE_V1:mock-nonce","prefill":json!({"protocol":"sidera-pi-tool-bridge-v1",
            "nonce":"mock-nonce","toolCallId":"s1","tool":SEARCH_TOOL,"params":{"query":"spin"}}).to_string()}));
    assert_eq!(host.responses(1)[0].1["error"], "SIDERA_PI_TOOL_CANCELLED");
    assert_eq!(host.terminals().len(), 2);
    let inner = host.runtime.inner.lock().unwrap();
    let turn = inner
        .process
        .as_ref()
        .unwrap()
        .active_turn
        .as_ref()
        .unwrap();
    assert_eq!(turn.message_id, "round3");
    assert!(!turn.terminal_emitted);
    assert!(turn.ledger.is_empty());
    assert!(turn.known_tools.is_empty());
}


#[test]
fn production_institution_guidance_reaches_read_and_finalize_without_rewriting_evidence() {
    use research_hotspots_core::institution_agent as online;
    let mut search = institution_fixture(2, "guidance-search");
    search.run.candidates[0].abstract_text = Some("We compare estimators using absolute error.".into());
    search.run.candidates[1].abstract_text = Some("We found no accuracy improvement in this experiment.".into());
    let expected = [search.abstract_evidence("online-0").unwrap(), search.abstract_evidence("online-1").unwrap()];
    for historical in [false, true] {
        let fixture = search.clone();
        let host = MockHost::new(move |job, turn| {
            if job.tool == online::SEARCH_TOOL {
                let result = turn.institution.as_mut().unwrap().add_search(job.request.request_id.clone(), fixture.clone())?;
                Ok(crate::sidera_rag::SideraRagToolExecution { result })
            } else { turn.execute_institution_evidence(&job.tool, job.params.clone()) }
        });
        host.begin_institution("guidance-round");
        let params = if historical {
            {
                let mut inner = host.runtime.inner.lock().unwrap();
                let online = inner.process.as_mut().unwrap().active_turn.as_mut().unwrap().rag.institution.as_mut().unwrap();
                for source in &expected { online.historical.insert(source.id.clone(), source.clone()); }
            }
            json!({"evidenceIds": expected.iter().map(|e| &e.id).collect::<Vec<_>>()})
        } else {
            host.request("guidance-search-request", online::SEARCH_TOOL, json!({"query":"fixture"}));
            assert_eq!(host.responses(1)[0].1["ok"], true);
            json!({"searchId":"guidance-search", "candidateIds":["online-0", "online-1"]})
        };
        host.request("guidance-read", online::READ_TOOL, params);
        let read = host.responses(1).remove(0).1;
        assert_eq!(read["ok"], true);
        assert!(read["result"]["instruction"].as_str().unwrap().ends_with(online::ABSTRACT_EVIDENCE_GUIDANCE));
        for (record, source) in read["result"]["records"].as_array().unwrap().iter().zip(&expected) {
            assert_eq!(record["evidenceId"], source.id);
            assert_eq!(record["abstractText"], json!(source.candidate.abstract_text));
            assert_eq!(record["capturedAtMs"], json!(source.captured_at_ms));
        }
        let summary = "The supplied excerpts leave full-paper comparison criteria unknown.";
        host.request("guidance-finalize", online::FINALIZE_TOOL, json!({"references": expected.iter().enumerate().map(|(i,e)|
            json!({"evidenceId":e.id,"citationIndex":i+1,"role":"cited","relationSummary":summary})).collect::<Vec<_>>() }));
        let finalized = host.responses(1).remove(0).1;
        assert_eq!(finalized["ok"], true);
        assert!(finalized["result"]["instruction"].as_str().unwrap().ends_with(online::ABSTRACT_EVIDENCE_GUIDANCE));
        assert_eq!(finalized["result"]["accepted"], 2);
        for (reference, source) in finalized["result"]["references"].as_array().unwrap().iter().zip(&expected) {
            assert_eq!(reference["evidenceId"], source.id);
            assert_eq!(reference["relationSummary"], summary);
        }
        host.rpc(json!({"type":"agent_settled"}));
        let terminals = host.terminals();
        assert_eq!(terminals.len(), 1);
        assert_eq!(terminals[0]["evidenceGateStatus"], "evidence-verified");
        for (reference, source) in terminals[0]["entityRefs"].as_array().unwrap().iter().zip(&expected) {
            assert_eq!(reference["institutionEvidence"], serde_json::to_value(source).unwrap());
        }
    }
}
