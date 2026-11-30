#![allow(dead_code)]

// Alias only the event sink, not the desktop runtime. This compiles the exact
// production JSONL/lifecycle source with captured events and mock child pipes.
#[cfg(test)]
extern crate self as tauri;

#[cfg(test)]
#[derive(Clone, Default)]
pub struct AppHandle {
    pub events: std::sync::Arc<std::sync::Mutex<Vec<serde_json::Value>>>,
}

#[cfg(test)]
pub trait Emitter {
    fn emit<T: serde::Serialize>(&self, name: &str, value: T) -> Result<(), String>;
}

#[cfg(test)]
impl Emitter for AppHandle {
    fn emit<T: serde::Serialize>(&self, _: &str, value: T) -> Result<(), String> {
        self.events
            .lock()
            .unwrap()
            .push(serde_json::to_value(value).unwrap());
        Ok(())
    }
}

#[cfg(test)]
mod sidera_pi_runtime {
    include!("../../src/sidera_pi_runtime.rs");
    mod bridge_tests {
        use super::*;
        include!("bridge_tests.rs");
    }
}

#[cfg(test)]
#[path = "../../src/sidera_pi_sessions.rs"]
mod sidera_pi_sessions;

#[path = "../../src/sidera_conversations.rs"]
mod sidera_conversations;

#[path = "../../src/sidera_stream_gate.rs"]
mod sidera_stream_gate;

#[path = "../../src/sidera_tool_lifecycle.rs"]
mod sidera_tool_lifecycle;

#[path = "../../src/sidera_dev_acceptance.rs"]
mod sidera_dev_acceptance;

// Run the real scoped-policy sources without linking the prohibited Tauri
// desktop test host. No embedding/GPU/provider work is allowed in this harness.
#[cfg(test)]
#[path = "../../src/sidera_research_context.rs"]
mod sidera_research_context;

#[cfg(test)]
#[path = "../../src/sidera_rag.rs"]
mod sidera_rag;

#[cfg(test)]
mod semantic_embedding {
    pub enum SemanticEmbeddingDevice {
        Cpu,
    }

    pub struct SemanticEmbeddingRuntime;

    impl SemanticEmbeddingRuntime {
        pub fn load(_: SemanticEmbeddingDevice) -> Result<Self, String> {
            panic!("Embedding execution is forbidden in this policy-only test harness")
        }

        pub fn load_document_index_cpu() -> Result<Self, String> {
            panic!("Embedding execution is forbidden in this policy-only test harness")
        }

        pub fn embed_query(&mut self, _: &str) -> Result<Vec<f32>, String> {
            panic!("Embedding execution is forbidden in this policy-only test harness")
        }
    }
}
