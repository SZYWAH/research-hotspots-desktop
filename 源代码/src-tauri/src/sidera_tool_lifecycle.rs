//! Shared, Tauri-free lifecycle policy. Production and the CPU-only harness use
//! the same request ledger, deadlines, and cancellation handles.
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rusqlite::{Connection, InterruptHandle};

pub const RAG_QUEUE_CAPACITY: usize = 16;
pub const RAG_REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
pub const SCOPED_TURN_TIMEOUT: Duration = Duration::from_secs(180);
pub const CANCEL_GRACE: Duration = Duration::from_secs(3);
pub const INSTITUTION_REQUEST_TIMEOUT: Duration = Duration::from_secs(95);

#[derive(Clone, Debug, Default)]
pub struct AuthPauseClock(Arc<Mutex<(Option<Instant>, Duration)>>);
impl AuthPauseClock {
    pub fn set_waiting_at(&self, waiting: bool, now: Instant) {
        if let Ok(mut state) = self.0.lock() {
            if waiting && state.0.is_none() { state.0 = Some(now); }
            if !waiting { if let Some(start) = state.0.take() { state.1 += now.saturating_duration_since(start); } }
        }
    }
    pub fn elapsed_at(&self, now: Instant) -> Duration {
        self.0.lock().map(|s| s.1 + s.0.map_or(Duration::ZERO, |start| now.saturating_duration_since(start))).unwrap_or_default()
    }
    pub fn waiting(&self) -> bool { self.0.lock().is_ok_and(|s| s.0.is_some()) }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnKey {
    pub epoch: u64,
    pub session_id: String,
    pub message_id: String,
    pub revision: u64,
}

#[derive(Clone)]
pub struct ToolCancellation {
    cancelled: Arc<AtomicBool>,
    interrupt: Arc<Mutex<Option<InterruptHandle>>>,
    deadline: Option<Instant>,
    auth_clock: Option<(AuthPauseClock, Duration)>,
}

impl std::fmt::Debug for ToolCancellation {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ToolCancellation")
            .field("cancelled", &self.cancelled.load(Ordering::Acquire))
            .field("deadline", &self.deadline)
            .finish()
    }
}

impl ToolCancellation {
    pub fn new(deadline: Option<Instant>) -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
            interrupt: Arc::new(Mutex::new(None)),
            deadline,
            auth_clock: None,
        }
    }

    pub fn check_at(&self, now: Instant) -> Result<(), String> {
        if self.cancelled.load(Ordering::Acquire) {
            return Err("SIDERA_PI_TOOL_CANCELLED".into());
        }
        let credit = self.auth_clock.as_ref().map_or(Duration::ZERO, |(clock, initial)| clock.elapsed_at(now).saturating_sub(*initial));
        if self.deadline.is_some_and(|deadline| now.saturating_duration_since(deadline) >= credit && now >= deadline) {
            return Err(if self.auth_clock.is_some() { "SIDERA_PI_INSTITUTION_TOOL_TIMEOUT" } else { "SIDERA_PI_LOCAL_TOOL_TIMEOUT" }.into());
        }
        Ok(())
    }

    pub fn check(&self) -> Result<(), String> {
        self.check_at(Instant::now())
    }

    pub fn bind_sqlite(&self, connection: &Connection) -> Result<(), String> {
        self.check()?;
        let mut interrupt = self
            .interrupt
            .lock()
            .map_err(|_| "SIDERA_PI_TOOL_CANCELLED".to_string())?;
        *interrupt = Some(connection.get_interrupt_handle());
        // Close the race between check() and installing the interrupt handle.
        if let Err(error) = self.check() {
            if let Some(handle) = interrupt.as_ref() {
                handle.interrupt();
            }
            return Err(error);
        }
        Ok(())
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        if let Ok(interrupt) = self.interrupt.lock() {
            if let Some(handle) = interrupt.as_ref() {
                handle.interrupt();
            }
        }
    }

    pub fn set_auth_waiting(&self, waiting: bool) {
        if let Some((clock, _)) = &self.auth_clock { clock.set_waiting_at(waiting, Instant::now()); }
    }
}

#[derive(Clone, Debug)]
pub struct BridgeRequest {
    pub key: TurnKey,
    pub request_id: String,
    pub tool_call_id: String,
    pub deadline: Option<Instant>,
    pub cancellation: ToolCancellation,
}

impl BridgeRequest {
    pub fn institution(mut self, clock: AuthPauseClock, now: Instant) -> Self {
        self.deadline = Some(now + INSTITUTION_REQUEST_TIMEOUT);
        self.cancellation.deadline = self.deadline;
        self.cancellation.auth_clock = Some((clock.clone(), clock.elapsed_at(now)));
        self
    }
    pub fn new(
        key: TurnKey,
        request_id: String,
        tool_call_id: String,
        rag: bool,
        now: Instant,
    ) -> Self {
        let deadline = rag.then_some(now + RAG_REQUEST_TIMEOUT);
        Self {
            key,
            request_id,
            tool_call_id,
            deadline,
            cancellation: ToolCancellation::new(deadline),
        }
    }
}

#[derive(Debug, Default)]
pub struct BridgeLedger {
    pending: HashMap<String, BridgeRequest>,
    responded: HashSet<String>,
    tool_requests: HashMap<String, String>,
}

impl BridgeLedger {
    /// Duplicate request IDs never execute or receive a second response.
    pub fn register(&mut self, request: BridgeRequest) -> Result<bool, &'static str> {
        if self.pending.contains_key(&request.request_id)
            || self.responded.contains(&request.request_id)
        {
            return Ok(false);
        }
        if self.tool_requests.contains_key(&request.tool_call_id) {
            return Err("SIDERA_PI_TOOL_REQUEST_DUPLICATE");
        }
        if self.pending.len() >= RAG_QUEUE_CAPACITY {
            return Err("SIDERA_PI_TOOL_QUEUE_FULL");
        }
        self.tool_requests
            .insert(request.tool_call_id.clone(), request.request_id.clone());
        self.pending.insert(request.request_id.clone(), request);
        Ok(true)
    }

    pub fn contains(&self, request_id: &str) -> bool {
        self.pending.contains_key(request_id)
    }

    /// Rejected or retired requests still get one explicit response, never work.
    pub fn reject_once(&mut self, request_id: &str) -> bool {
        if self.pending.contains_key(request_id) {
            return false;
        }
        self.responded.insert(request_id.to_string())
    }

    pub fn is_empty(&self) -> bool {
        self.pending.is_empty()
    }

    pub fn absorb_retired(&mut self, other: Self) {
        debug_assert!(other.pending.is_empty());
        self.responded.extend(other.responded);
        self.tool_requests.extend(other.tool_requests);
    }

    /// Claim before writing: even a failed pipe write cannot produce a duplicate.
    pub fn respond(&mut self, request_id: &str) -> Option<BridgeRequest> {
        let request = self.pending.remove(request_id)?;
        self.responded.insert(request_id.to_string());
        Some(request)
    }

    pub fn cancel_all(&mut self) -> Vec<BridgeRequest> {
        let requests = self
            .pending
            .drain()
            .map(|(_, request)| request)
            .collect::<Vec<_>>();
        for request in &requests {
            request.cancellation.cancel();
            self.responded.insert(request.request_id.clone());
        }
        requests
    }

    pub fn expired(&self, now: Instant) -> bool {
        self.pending
            .values()
            .any(|request| request.cancellation.check_at(now).is_err_and(|code| code.ends_with("TIMEOUT")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(id: usize, now: Instant, rag: bool) -> BridgeRequest {
        BridgeRequest::new(
            TurnKey {
                epoch: 2,
                session_id: "s".into(),
                message_id: "m".into(),
                revision: 7,
            },
            format!("r{id}"),
            format!("c{id}"),
            rag,
            now,
        )
    }

    #[test]
    fn sqlite_binding_observes_cancellation_and_retired_responses_stay_one_shot() {
        let connection = Connection::open_in_memory().unwrap();
        let guard = ToolCancellation::new(None);
        guard.bind_sqlite(&connection).unwrap();
        guard.cancel();
        assert_eq!(
            guard.bind_sqlite(&connection).unwrap_err(),
            "SIDERA_PI_TOOL_CANCELLED"
        );
        let mut first = BridgeLedger::default();
        first.register(request(1, Instant::now(), true)).unwrap();
        first.respond("r1").unwrap();
        let mut retained = BridgeLedger::default();
        retained.absorb_retired(first);
        assert!(!retained.reject_once("r1"));
        assert!(retained.reject_once("late"));
        assert!(!retained.reject_once("late"));
    }

    #[test]
    fn cancellation_drains_once_and_late_results_cannot_respond() {
        let now = Instant::now();
        let mut ledger = BridgeLedger::default();
        let first = request(1, now, true);
        let guard = first.cancellation.clone();
        assert!(ledger.register(first).unwrap());
        assert!(!ledger.register(request(1, now, true)).unwrap());
        assert_eq!(ledger.cancel_all().len(), 1);
        assert_eq!(guard.check_at(now).unwrap_err(), "SIDERA_PI_TOOL_CANCELLED");
        assert!(ledger.respond("r1").is_none());
        assert!(ledger.cancel_all().is_empty());
        assert!(!ledger.register(request(1, now, true)).unwrap());
    }

    #[test]
    fn deadlines_include_queue_time_but_not_approval_waits() {
        let now = Instant::now();
        let mut ledger = BridgeLedger::default();
        ledger.register(request(1, now, true)).unwrap();
        assert!(!ledger.expired(now + Duration::from_secs(59)));
        assert!(ledger.expired(now + Duration::from_secs(60)));
        ledger.cancel_all();
        ledger.register(request(2, now, false)).unwrap();
        assert!(!ledger.expired(now + Duration::from_secs(600)));
    }

    #[test]
    fn institution_auth_pauses_only_its_clock_and_cancellation_still_wins() {
        let now = Instant::now(); let clock = AuthPauseClock::default();
        let online = request(1, now, true).institution(clock.clone(), now);
        let mut ledger = BridgeLedger::default(); ledger.register(online.clone()).unwrap();
        assert!(!ledger.expired(now + Duration::from_secs(65)));
        clock.set_waiting_at(true, now + Duration::from_secs(70));
        clock.set_waiting_at(true, now + Duration::from_secs(80)); // no heartbeat renewal
        assert!(!ledger.expired(now + Duration::from_secs(1_000)));
        clock.set_waiting_at(false, now + Duration::from_secs(1_000));
        assert!(!ledger.expired(now + Duration::from_secs(1_024)));
        assert!(ledger.expired(now + Duration::from_secs(1_025)));
        assert_eq!(online.cancellation.check_at(now + Duration::from_secs(1_025)).unwrap_err(), "SIDERA_PI_INSTITUTION_TOOL_TIMEOUT");
        online.cancellation.cancel();
        clock.set_waiting_at(true, now + Duration::from_secs(1_025));
        assert_eq!(online.cancellation.check_at(now + Duration::from_secs(2_000)).unwrap_err(), "SIDERA_PI_TOOL_CANCELLED");
        let local = request(2, now, true);
        assert_eq!(local.cancellation.check_at(now + Duration::from_secs(60)).unwrap_err(), "SIDERA_PI_LOCAL_TOOL_TIMEOUT");
    }

    #[test]
    fn a_new_online_request_does_not_borrow_past_auth_pause_credit() {
        let now = Instant::now(); let clock = AuthPauseClock::default();
        clock.set_waiting_at(true, now); clock.set_waiting_at(false, now + Duration::from_secs(500));
        let later = now + Duration::from_secs(510);
        let online = request(1, later, true).institution(clock.clone(), later);
        assert!(online.cancellation.check_at(later + Duration::from_secs(94)).is_ok());
        assert_eq!(online.cancellation.check_at(later + Duration::from_secs(95)).unwrap_err(), "SIDERA_PI_INSTITUTION_TOOL_TIMEOUT");
        let mut ledger = BridgeLedger::default(); ledger.register(online.clone()).unwrap();
        assert_eq!(ledger.cancel_all().len(), 1);
        assert!(ledger.respond("r1").is_none()); assert!(!ledger.reject_once("r1"));
    }

    #[test]
    fn bounded_admission_and_duplicate_tool_calls_never_execute_twice() {
        let now = Instant::now();
        let mut ledger = BridgeLedger::default();
        for id in 0..RAG_QUEUE_CAPACITY {
            assert!(ledger.register(request(id, now, true)).unwrap());
        }
        assert_eq!(
            ledger.register(request(99, now, true)).unwrap_err(),
            "SIDERA_PI_TOOL_QUEUE_FULL"
        );
        ledger.respond("r0").unwrap();
        let mut duplicate = request(0, now, true);
        duplicate.request_id = "new-request-same-tool".into();
        assert_eq!(
            ledger.register(duplicate).unwrap_err(),
            "SIDERA_PI_TOOL_REQUEST_DUPLICATE"
        );
        assert!(ledger.respond("r0").is_none());
    }
}
