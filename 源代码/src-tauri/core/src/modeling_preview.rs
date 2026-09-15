use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const MODELING_PREVIEW_PROTOCOL_VERSION: &str = "sidera-modeling-preview-v1";
pub const MODELING_PREVIEW_EVENT_NAME: &str = "sidera-semantic-modeling-preview-v1";
pub const MODELING_PREVIEW_SAMPLE_LIMIT: usize = 4_096;
pub const MODELING_PREVIEW_BATCH_LIMIT: usize = 256;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ModelingPreviewEventKind {
    Start,
    PaperBatch,
    ProtoHotspotBatch,
    AssignmentDelta,
    LayoutDelta,
    LineageDelta,
    Commit,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewBatchRange {
    pub start: usize,
    pub end: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewVersions {
    pub algorithm: String,
    pub layout: String,
    pub projection: String,
    pub embedding_model: String,
    pub embedding_revision: String,
    pub hotspot_identity: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewCounts {
    pub paper_total: usize,
    pub paper_processed: usize,
    pub paper_cached: usize,
    pub paper_inferred: usize,
    pub visible_papers: usize,
    pub proto_hotspots: usize,
    pub assignments: usize,
    pub layouts: usize,
    pub lineage: usize,
    pub emitted_events: u64,
    pub coalesced_layouts: u64,
    pub discarded_events: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewPaper {
    pub paper_id: String,
    pub slot: String,
    pub embedding_state: String,
    pub representative: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewHotspot {
    pub hotspot_id: String,
    pub label: String,
    pub field: String,
    pub paper_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewAssignment {
    pub paper_id: String,
    pub hotspot_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewLayout {
    pub entity_kind: String,
    pub entity_id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelingPreviewLineage {
    pub from_hotspot_id: String,
    pub to_hotspot_id: String,
    pub relation_type: String,
    pub member_overlap: f64,
    pub identity_key_match: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SemanticModelingPreviewEventV1 {
    pub protocol_version: String,
    pub operation_id: String,
    pub database_identity: String,
    pub project_id: String,
    pub input_library_revision: i64,
    pub generation: u64,
    pub sequence: u64,
    pub kind: ModelingPreviewEventKind,
    pub stage: String,
    pub batch: ModelingPreviewBatchRange,
    pub temporary: bool,
    pub status: String,
    pub versions: ModelingPreviewVersions,
    pub counts: ModelingPreviewCounts,
    #[serde(default)]
    pub papers: Vec<ModelingPreviewPaper>,
    #[serde(default)]
    pub hotspots: Vec<ModelingPreviewHotspot>,
    #[serde(default)]
    pub assignments: Vec<ModelingPreviewAssignment>,
    #[serde(default)]
    pub layouts: Vec<ModelingPreviewLayout>,
    #[serde(default)]
    pub lineage: Vec<ModelingPreviewLineage>,
    pub snapshot_id: Option<String>,
    pub terminal_reason: Option<String>,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SemanticModelingPreviewSnapshotV1 {
    pub protocol_version: String,
    pub operation_id: String,
    pub database_identity: String,
    pub project_id: String,
    pub input_library_revision: i64,
    pub generation: u64,
    pub sequence: u64,
    pub stage: String,
    pub temporary: bool,
    pub status: String,
    pub versions: ModelingPreviewVersions,
    pub counts: ModelingPreviewCounts,
    pub papers: Vec<ModelingPreviewPaper>,
    pub hotspots: Vec<ModelingPreviewHotspot>,
    pub assignments: Vec<ModelingPreviewAssignment>,
    pub layouts: Vec<ModelingPreviewLayout>,
    pub lineage: Vec<ModelingPreviewLineage>,
    pub snapshot_id: Option<String>,
    pub terminal_reason: Option<String>,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone)]
pub struct ModelingPreviewReducer {
    snapshot: SemanticModelingPreviewSnapshotV1,
    papers: BTreeMap<String, ModelingPreviewPaper>,
    hotspots: BTreeMap<String, ModelingPreviewHotspot>,
    assignments: BTreeMap<String, ModelingPreviewAssignment>,
    layouts: BTreeMap<String, ModelingPreviewLayout>,
    lineage: BTreeMap<String, ModelingPreviewLineage>,
}

impl ModelingPreviewReducer {
    pub fn from_start(event: &SemanticModelingPreviewEventV1) -> Result<Self, String> {
        if event.kind != ModelingPreviewEventKind::Start
            || event.protocol_version != MODELING_PREVIEW_PROTOCOL_VERSION
            || event.sequence == 0
            || event.operation_id.trim().is_empty()
        {
            return Err("MODELING_PREVIEW_START_INVALID".into());
        }
        let snapshot = SemanticModelingPreviewSnapshotV1 {
            protocol_version: event.protocol_version.clone(),
            operation_id: event.operation_id.clone(),
            database_identity: event.database_identity.clone(),
            project_id: event.project_id.clone(),
            input_library_revision: event.input_library_revision,
            generation: event.generation,
            sequence: event.sequence,
            stage: event.stage.clone(),
            temporary: event.temporary,
            status: event.status.clone(),
            versions: event.versions.clone(),
            counts: event.counts.clone(),
            papers: Vec::new(),
            hotspots: Vec::new(),
            assignments: Vec::new(),
            layouts: Vec::new(),
            lineage: Vec::new(),
            snapshot_id: event.snapshot_id.clone(),
            terminal_reason: event.terminal_reason.clone(),
            updated_at_ms: event.updated_at_ms,
        };
        let mut reducer = Self {
            snapshot,
            papers: BTreeMap::new(),
            hotspots: BTreeMap::new(),
            assignments: BTreeMap::new(),
            layouts: BTreeMap::new(),
            lineage: BTreeMap::new(),
        };
        reducer.merge_payload(event);
        Ok(reducer)
    }

    pub fn apply(&mut self, event: &SemanticModelingPreviewEventV1) -> bool {
        if matches!(
            self.snapshot.status.as_str(),
            "committed" | "cancelled" | "failed" | "interrupted"
        ) || event.protocol_version != MODELING_PREVIEW_PROTOCOL_VERSION
            || event.operation_id != self.snapshot.operation_id
            || event.database_identity != self.snapshot.database_identity
            || event.project_id != self.snapshot.project_id
            || event.input_library_revision != self.snapshot.input_library_revision
            || event.generation != self.snapshot.generation
            || event.sequence <= self.snapshot.sequence
        {
            self.snapshot.counts.discarded_events =
                self.snapshot.counts.discarded_events.saturating_add(1);
            return false;
        }
        self.snapshot.sequence = event.sequence;
        self.snapshot.stage = event.stage.clone();
        self.snapshot.temporary = event.temporary;
        self.snapshot.status = event.status.clone();
        self.snapshot.versions = event.versions.clone();
        self.snapshot.counts = event.counts.clone();
        self.snapshot.snapshot_id = event.snapshot_id.clone();
        self.snapshot.terminal_reason = event.terminal_reason.clone();
        self.snapshot.updated_at_ms = event.updated_at_ms;
        self.merge_payload(event);
        true
    }

    pub fn snapshot(&self) -> SemanticModelingPreviewSnapshotV1 {
        let mut snapshot = self.snapshot.clone();
        snapshot.papers = self.papers.values().cloned().collect();
        snapshot.hotspots = self.hotspots.values().cloned().collect();
        snapshot.assignments = self.assignments.values().cloned().collect();
        snapshot.layouts = self.layouts.values().cloned().collect();
        snapshot.lineage = self.lineage.values().cloned().collect();
        snapshot
    }

    pub fn sequence(&self) -> u64 {
        self.snapshot.sequence
    }

    pub fn counts(&self) -> &ModelingPreviewCounts {
        &self.snapshot.counts
    }

    pub fn input_library_revision(&self) -> i64 {
        self.snapshot.input_library_revision
    }

    pub fn versions(&self) -> &ModelingPreviewVersions {
        &self.snapshot.versions
    }

    fn merge_payload(&mut self, event: &SemanticModelingPreviewEventV1) {
        for paper in &event.papers {
            self.papers.insert(paper.paper_id.clone(), paper.clone());
        }
        for hotspot in &event.hotspots {
            self.hotspots
                .insert(hotspot.hotspot_id.clone(), hotspot.clone());
        }
        for assignment in &event.assignments {
            self.assignments
                .insert(assignment.paper_id.clone(), assignment.clone());
        }
        for layout in &event.layouts {
            self.layouts.insert(
                format!("{}:{}", layout.entity_kind, layout.entity_id),
                layout.clone(),
            );
        }
        for lineage in &event.lineage {
            self.lineage.insert(
                format!(
                    "{}:{}:{}",
                    lineage.from_hotspot_id, lineage.to_hotspot_id, lineage.relation_type
                ),
                lineage.clone(),
            );
        }
    }
}

pub fn stable_paper_slot(paper_id: &str) -> String {
    let digest = Sha256::digest(paper_id.as_bytes());
    digest[..8]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub fn deterministic_visual_sample<'a>(
    paper_ids: impl IntoIterator<Item = &'a str>,
    limit: usize,
) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut ranked = paper_ids
        .into_iter()
        .filter(|paper_id| seen.insert((*paper_id).to_string()))
        .map(|paper_id| {
            (
                Sha256::digest(paper_id.as_bytes()).to_vec(),
                paper_id.to_string(),
            )
        })
        .collect::<Vec<_>>();
    ranked.sort_by(|left, right| left.0.cmp(&right.0).then_with(|| left.1.cmp(&right.1)));
    ranked
        .into_iter()
        .take(limit)
        .map(|(_, paper_id)| paper_id)
        .collect()
}

pub fn quantize_preview_coordinate(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    (value * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(kind: ModelingPreviewEventKind, sequence: u64) -> SemanticModelingPreviewEventV1 {
        SemanticModelingPreviewEventV1 {
            protocol_version: MODELING_PREVIEW_PROTOCOL_VERSION.into(),
            operation_id: "operation-1".into(),
            database_identity: "db-sha256".into(),
            project_id: "project-default".into(),
            input_library_revision: 7,
            generation: 2,
            sequence,
            kind,
            stage: "embedding".into(),
            batch: ModelingPreviewBatchRange::default(),
            temporary: true,
            status: "running".into(),
            versions: ModelingPreviewVersions::default(),
            counts: ModelingPreviewCounts::default(),
            papers: Vec::new(),
            hotspots: Vec::new(),
            assignments: Vec::new(),
            layouts: Vec::new(),
            lineage: Vec::new(),
            snapshot_id: None,
            terminal_reason: None,
            updated_at_ms: 10,
        }
    }

    #[test]
    fn sample_is_deterministic_and_bounded() {
        let ids = (0..20)
            .map(|index| format!("paper-{index}"))
            .collect::<Vec<_>>();
        let forward = deterministic_visual_sample(ids.iter().map(String::as_str), 7);
        let reverse = deterministic_visual_sample(ids.iter().rev().map(String::as_str), 7);
        assert_eq!(forward, reverse);
        assert_eq!(forward.len(), 7);
        assert_eq!(stable_paper_slot("paper-1").len(), 16);
    }

    #[test]
    fn reducer_rejects_duplicate_stale_and_foreign_events() {
        let start = event(ModelingPreviewEventKind::Start, 1);
        let mut reducer = ModelingPreviewReducer::from_start(&start).unwrap();
        let mut paper = event(ModelingPreviewEventKind::PaperBatch, 2);
        paper.papers.push(ModelingPreviewPaper {
            paper_id: "paper-1".into(),
            slot: stable_paper_slot("paper-1"),
            embedding_state: "cached".into(),
            representative: false,
        });
        assert!(reducer.apply(&paper));
        assert!(!reducer.apply(&paper));
        let mut foreign = event(ModelingPreviewEventKind::LayoutDelta, 3);
        foreign.operation_id = "operation-old".into();
        assert!(!reducer.apply(&foreign));
        let snapshot = reducer.snapshot();
        assert_eq!(snapshot.sequence, 2);
        assert_eq!(snapshot.papers.len(), 1);
        assert_eq!(snapshot.counts.discarded_events, 2);
    }

    #[test]
    fn reducer_preserves_terminal_commit_truth() {
        let start = event(ModelingPreviewEventKind::Start, 1);
        let mut reducer = ModelingPreviewReducer::from_start(&start).unwrap();
        let mut commit = event(ModelingPreviewEventKind::Commit, 2);
        commit.stage = "complete".into();
        commit.status = "committed".into();
        commit.temporary = false;
        commit.snapshot_id = Some("snapshot-1".into());
        assert!(reducer.apply(&commit));
        let snapshot = reducer.snapshot();
        assert_eq!(snapshot.status, "committed");
        assert!(!snapshot.temporary);
        assert_eq!(snapshot.snapshot_id.as_deref(), Some("snapshot-1"));
        let mut late = event(ModelingPreviewEventKind::PaperBatch, 3);
        late.status = "running".into();
        assert!(!reducer.apply(&late));
        assert_eq!(reducer.snapshot().status, "committed");
    }

    #[test]
    fn protocol_accepts_the_complete_nonterminal_sequence() {
        let start = event(ModelingPreviewEventKind::Start, 1);
        let mut reducer = ModelingPreviewReducer::from_start(&start).unwrap();
        for (offset, kind) in [
            ModelingPreviewEventKind::PaperBatch,
            ModelingPreviewEventKind::ProtoHotspotBatch,
            ModelingPreviewEventKind::AssignmentDelta,
            ModelingPreviewEventKind::LayoutDelta,
            ModelingPreviewEventKind::LineageDelta,
        ]
        .into_iter()
        .enumerate()
        {
            let sequence = offset as u64 + 2;
            assert!(reducer.apply(&event(kind, sequence)));
        }
        assert_eq!(reducer.sequence(), 6);
    }

    #[test]
    fn coordinate_quantization_is_stable() {
        assert_eq!(quantize_preview_coordinate(1.234567), 1.2346);
        assert_eq!(quantize_preview_coordinate(f64::NAN), 0.0);
    }
}
