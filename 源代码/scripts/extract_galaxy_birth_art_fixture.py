"""Read-only geometry extraction; generated output contains no document text or paths.

Usage: python scripts/extract_galaxy_birth_art_fixture.py --database COPY.sqlite
       --output src/lib/fixtures/galaxy-birth-art-review-v1.json

Sampling exactly follows core/modeling_preview.rs: SHA-256 paper-ID order,
first 4096 ordinary papers, union all representative_rank IS NOT NULL.
The original IDs are used only inside this process, before anonymization.
"""
import argparse
import collections
import hashlib
import json
import math
from pathlib import Path
import sqlite3


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def anonymous(kind, value):
    return kind + "-" + digest("sidera-art-review-v1:" + kind + ":" + value)[:24]


def canonical(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), allow_nan=False)


def extract(database, project_id):
    # Normal read-only mode honors committed WAL data; immutable=1 would not.
    uri = database.resolve().as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as connection:
        connection.execute("PRAGMA query_only=ON")
        connection.execute("BEGIN")
        snapshot = connection.execute(
            "SELECT s.id,s.paper_count,s.hotspot_count,s.library_revision,s.algorithm_version,"
            "s.layout_version,s.projection_version,s.embedding_model_id,s.embedding_model_revision,"
            "s.hotspot_identity_version FROM v20_analysis_state a "
            "JOIN v20_analysis_snapshots s ON a.active_snapshot_id=s.id "
            "WHERE a.project_id=? AND s.status='ready'", (project_id,)
        ).fetchone()
        if not snapshot:
            raise ValueError("No active ready V20 snapshot")
        raw_hotspots = connection.execute(
            "SELECT hotspot_id,payload_json,paper_count,x,y,z FROM v20_hotspots "
            "WHERE snapshot_id=? ORDER BY hotspot_id", (snapshot[0],)
        ).fetchall()
        raw_papers = connection.execute(
            "SELECT paper_id,hotspot_id,x,y,z,representative_rank FROM v20_paper_memberships "
            "WHERE snapshot_id=? ORDER BY paper_id", (snapshot[0],)
        ).fetchall()
        raw_lineage = connection.execute(
            "SELECT from_hotspot_id,to_hotspot_id,relation_type,member_overlap,identity_key_match "
            "FROM v20_hotspot_lineage WHERE to_snapshot_id=? "
            "ORDER BY from_hotspot_id,to_hotspot_id", (snapshot[0],)
        ).fetchall()
        connection.rollback()
    if len(raw_papers) != snapshot[1] or len(raw_hotspots) != snapshot[2]:
        raise ValueError("Snapshot table counts do not match the active V20")
    ids = [row[0] for row in raw_papers]
    if len(set(ids)) != len(ids):
        raise ValueError("Duplicate paper identity")
    ordinary = set(sorted(ids, key=lambda value: (hashlib.sha256(value.encode()).digest(), value))[:4096])
    representatives = {row[0] for row in raw_papers if row[5] is not None}
    membership_counts = collections.Counter(row[1] for row in raw_papers)
    fields = sorted({json.loads(row[1])["field"] for row in raw_hotspots})
    field_indices = {value: index for index, value in enumerate(fields)}
    hotspot_indices = {row[0]: index for index, row in enumerate(raw_hotspots)}
    hotspots = []
    for raw_id, payload_json, count, x, y, z in raw_hotspots:
        field_index = field_indices[json.loads(payload_json)["field"]]
        # The persisted hotspot summary count is not a partition of all papers.
        # Keep it as provenance, but size/select a system using exact membership.
        hotspots.append([anonymous("hotspot", raw_id), field_index, membership_counts[raw_id], x, y, z, count])
    papers = [
        [anonymous("paper", paper_id), hotspot_indices[hotspot_id], x, y, z,
         representative_rank, digest(paper_id)[:16], paper_id in ordinary]
        for paper_id, hotspot_id, x, y, z, representative_rank in raw_papers
    ]
    coordinates = [row[3:6] for row in hotspots] + [row[2:5] for row in papers]
    if not all(math.isfinite(float(value)) for point in coordinates for value in point):
        raise ValueError("Nonfinite V20 coordinate")
    lineage = [[anonymous("hotspot", source), anonymous("hotspot", target), relation, overlap, bool(match)]
               for source, target, relation, overlap, match in raw_lineage]
    geometry = {"hotspots": hotspots, "papers": papers, "lineage": lineage}
    fingerprint = digest(canonical(geometry))
    metadata = {
        "source": "readonly-v20-copy-geometry", "synthetic": False,
        "snapshotIdentity": anonymous("snapshot", snapshot[0]),
        "snapshotIdentitySha256": digest(snapshot[0]),
        "sourceCoordinateFingerprintSha256": digest(canonical([
            [[row[0], *row[2:]] for row in raw_hotspots], raw_papers,
        ])),
        "geometryFingerprintSha256": fingerprint,
        "libraryRevision": snapshot[3],
        "paperCount": len(papers), "hotspotCount": len(hotspots), "fieldCount": len(fields),
        "ordinarySampleCount": len(ordinary), "representativeCount": len(representatives),
        "previewCount": len(ordinary | representatives), "lineageCount": len(lineage),
        "paperCountSource": "exact-v20-paper-membership-count-per-hotspot",
        "storedHotspotSummaryPaperCount": sum(row[2] for row in raw_hotspots),
        "storedHotspotCountMismatchCount": sum(row[2] != membership_counts[row[0]] for row in raw_hotspots),
        "sampling": "sha256-original-paper-id-order-first-4096-union-representative-rank",
        "coordinateSpace": "v20-membership-global-raw", "coordinateRounding": "none",
        "textIncluded": False, "pathsIncluded": False,
        "versions": dict(zip(
            ["algorithm", "layout", "projection", "embeddingModel", "embeddingRevision", "hotspotIdentity"], snapshot[4:]
        )),
    }
    return {"schema": "sidera-galaxy-birth-art-review-fixture-v1", "metadata": metadata, **geometry}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--project", default="project-default")
    args = parser.parse_args()
    if args.output.resolve() == args.database.resolve():
        raise ValueError("Output must not overwrite the database")
    fixture = extract(args.database, args.project)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(canonical(fixture) + "\n", encoding="utf-8")
    print(json.dumps(fixture["metadata"], ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
