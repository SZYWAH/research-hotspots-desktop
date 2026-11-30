//! Conversation-owned Pi workers. Selecting a conversation never stops a worker.
//! Idle completed workers can be retired; active or reserved workers cannot.
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tauri::AppHandle;
use serde::Deserialize;

use crate::sidera_pi_runtime::{PiLaunchConfig, SideraPiAbortTurnInput,
    SideraPiRuntimeState, SideraPiRuntimeStatus, SideraPiSessionInfo,
    SideraPiSubmitPromptInput, SideraSessionStats, SideraToolApprovalDecisionInput};
use crate::sidera_rag::SideraRagRuntime;

struct SessionEntry {
    database_path: PathBuf,
    project_id: String,
    runtime: Arc<SideraPiRuntimeState>,
    // Protect the start -> submit RPC gap from idle-worker reclamation.
    pending_submission: bool,
    cancelled_submissions: HashSet<String>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PiSessionOwnerInput {
    pub database_dir: String,
    pub project_id: String,
    pub process_epoch: Option<u64>,
}

impl SessionEntry {
    fn matches_owner(&self, owner: Option<&PiSessionOwnerInput>) -> bool {
        owner.is_none_or(|owner| self.project_id == owner.project_id
            && self.database_path.parent() == Some(std::path::Path::new(&owner.database_dir))
            && owner.process_epoch.is_none_or(|epoch| self.runtime.process_epoch() == Some(epoch)))
    }
}

#[derive(Default)]
struct SessionPool {
    sessions: HashMap<String, SessionEntry>,
    selected: Option<String>,
}

pub struct SideraPiSessionPool {
    pool: Mutex<SessionPool>,
    // In particular, do not load an embedding model once per conversation.
    rag: Arc<SideraRagRuntime>,
}

impl Default for SideraPiSessionPool {
    fn default() -> Self {
        Self { pool: Mutex::new(SessionPool::default()), rag: Arc::new(SideraRagRuntime::default()) }
    }
}

impl SideraPiSessionPool {
    pub fn start_session(&self, app: &AppHandle, config: PiLaunchConfig) -> Result<SideraPiSessionInfo, String> {
        let id = config.conversation_id.trim().to_string();
        if id.is_empty() { return Err("SIDERA_PI_CONVERSATION_ID_INVALID".into()); }
        let mut pool = self.pool.lock().map_err(|_| "SIDERA_PI_RUNTIME_LOCKED")?;
        if let Some(entry) = pool.sessions.get(&id) {
            if entry.database_path != config.database_path || entry.project_id != config.project_id {
                return Err("SIDERA_PI_SESSION_OWNER_MISMATCH".into());
            }
            if entry.pending_submission || entry.runtime.status().active_message_id.is_some() {
                return Err("SIDERA_PI_TURN_ALREADY_ACTIVE".into());
            }
        }
        let entry = pool.sessions.entry(id.clone()).or_insert_with(|| SessionEntry {
            database_path: config.database_path.clone(), project_id: config.project_id.clone(),
            runtime: Arc::new(SideraPiRuntimeState::with_shared_rag(self.rag.clone())),
            pending_submission: false,
            cancelled_submissions: HashSet::new(),
        });
        entry.pending_submission = true;
        let result = entry.runtime.start_session(app, config);
        if result.is_err() { entry.pending_submission = false; }
        if result.is_ok() { pool.selected = Some(id.clone()); }
        // Retire only completed/failed idle workers. A newly started worker is
        // reserved until its prompt arrives, even if B starts in that interval.
        let idle: Vec<_> = pool.sessions.iter().filter(|(key, entry)| **key != id
            && !entry.pending_submission && entry.runtime.status().active_message_id.is_none())
            .map(|(key, _)| key.clone()).collect();
        for key in idle {
            if let Some(entry) = pool.sessions.remove(&key) { entry.runtime.stop_session(Some(app)); }
        }
        result
    }

    pub fn submit_prompt(&self, app: &AppHandle, input: SideraPiSubmitPromptInput) -> Result<(), String> {
        self.submit_prompt_owned(app, input, None)
    }

    pub fn submit_prompt_owned(&self, app: &AppHandle, input: SideraPiSubmitPromptInput, owner: Option<&PiSessionOwnerInput>) -> Result<(), String> {
        let mut pool = self.pool.lock().map_err(|_| "SIDERA_PI_RUNTIME_LOCKED")?;
        let entry = pool.sessions.get_mut(&input.session_id).ok_or("SIDERA_PI_SESSION_NOT_STARTED")?;
        if !entry.matches_owner(owner) { return Err("SIDERA_PI_SESSION_OWNER_MISMATCH".into()); }
        if entry.cancelled_submissions.remove(&input.message_id) {
            entry.pending_submission = false;
            return Err("SIDERA_PI_TURN_CANCELLED".into());
        }
        let result = entry.runtime.submit_prompt(app, input);
        entry.pending_submission = false;
        result
    }

    pub fn abort_turn(&self, input: SideraPiAbortTurnInput) -> Result<(), String> {
        let runtime = {
            let mut pool = self.pool.lock().map_err(|_| "SIDERA_PI_RUNTIME_LOCKED")?;
            let entry = pool.sessions.get_mut(&input.session_id).ok_or("SIDERA_PI_SESSION_NOT_STARTED")?;
            if entry.pending_submission { entry.cancelled_submissions.insert(input.message_id.clone()); }
            entry.runtime.clone()
        };
        runtime.abort_turn(input)
    }

    fn runtime(&self, id: Option<&str>) -> Result<Arc<SideraPiRuntimeState>, String> {
        let pool = self.pool.lock().map_err(|_| "SIDERA_PI_RUNTIME_LOCKED")?;
        let id = id.or(pool.selected.as_deref()).ok_or("SIDERA_PI_SESSION_NOT_STARTED")?;
        pool.sessions.get(id).map(|entry| entry.runtime.clone()).ok_or_else(|| "SIDERA_PI_SESSION_NOT_STARTED".into())
    }

    pub fn status(&self, id: Option<&str>) -> SideraPiRuntimeStatus {
        let mut status = self.runtime(id).map(|runtime| runtime.status())
            .unwrap_or_else(|_| SideraPiRuntimeStatus { phase: "idle".into(), ..Default::default() });
        status.supports_background_sessions = true;
        status
    }

    pub fn get_session_stats(&self, id: Option<&str>) -> Result<SideraSessionStats, String> {
        self.runtime(id)?.get_session_stats()
    }

    pub fn decide_tool_approval(&self, app: &AppHandle, input: SideraToolApprovalDecisionInput) -> Result<(), String> {
        let runtime = {
            let pool = self.pool.lock().map_err(|_| "SIDERA_PI_RUNTIME_LOCKED")?;
            pool.sessions.values().find(|entry| entry.runtime.owns_approval(&input.approval_id))
                .map(|entry| entry.runtime.clone()).ok_or("SIDERA_TOOL_APPROVAL_EXPIRED")?
        };
        runtime.decide_tool_approval(app, input)
    }

    pub fn stop_session(&self, app: Option<&AppHandle>, id: Option<&str>) {
        self.stop_owned_session(app, id, None);
    }

    pub fn stop_owned_session(&self, app: Option<&AppHandle>, id: Option<&str>, owner: Option<&PiSessionOwnerInput>) {
        let retired = {
            let Ok(mut pool) = self.pool.lock() else { return; };
            if let Some(id) = id {
                if pool.sessions.get(id).is_some_and(|entry| !entry.matches_owner(owner)) { return; }
                if pool.selected.as_deref() == Some(id) { pool.selected = None; }
                pool.sessions.remove(id).into_iter().collect::<Vec<_>>()
            } else {
                pool.selected = None;
                pool.sessions.drain().map(|(_, entry)| entry).collect()
            }
        };
        for entry in retired { entry.runtime.stop_session(app); }
    }

    pub fn recover_while_idle<T>(&self, recover: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        let pool = self.pool.lock().map_err(|_| "SIDERA_PI_RUNTIME_LOCKED")?;
        if pool.sessions.values().any(|entry| entry.pending_submission || entry.runtime.status().active_message_id.is_some()) {
            return Err("SIDERA_PI_TURN_ALREADY_ACTIVE".into());
        }
        // start_session and submit_prompt use this same lock, so no new turn
        // can start between the idle check and interrupted-turn recovery.
        recover()
    }

    #[cfg(test)]
    pub(crate) fn attach_mock(&self, id: &str, database_path: PathBuf, runtime: Arc<SideraPiRuntimeState>, reserved: bool) {
        self.pool.lock().unwrap().sessions.insert(id.into(), SessionEntry {
            database_path, project_id: "project".into(), runtime, pending_submission: reserved,
            cancelled_submissions: HashSet::new(),
        });
    }
}
