//! Debug-only, explicitly marked acceptance sandbox. No personal profile discovery.
use std::{fs, path::{Path, PathBuf}};
use serde::Serialize;
use sha2::{Digest, Sha256};

pub const ROOT_ENV: &str = "SIDERA_DEV_ACCEPTANCE_ROOT";
pub const ROOT_MARKER: &str = ".sidera-dev-acceptance";
pub const MARKER_VALUE: &str = "sidera-dev-acceptance-v1";
pub const PROJECT_IDS: [&str; 2] = ["acceptance-project-a", "acceptance-project-b"];
const LIBRARY_NAMES: [&str; 2] = ["library-a", "library-b"];
const LIBRARY_MARKER: &str = ".sidera-dev-acceptance-library";

#[derive(Clone, Debug)]
pub struct AcceptanceEnvironment { root: PathBuf, libraries: [PathBuf; 2] }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptanceInfo {
    pub root: String,
    pub libraries: [String; 2],
    pub project_ids: [String; 2],
}

pub fn environment() -> Result<Option<AcceptanceEnvironment>, String> {
    #[cfg(debug_assertions)]
    {
        let Some(root) = std::env::var_os(ROOT_ENV) else { return Ok(None); };
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_some_and(|value| !value.is_empty()) {
            return Err("SIDERA_ACCEPTANCE_WEBVIEW_OVERRIDE_CONFLICT".into());
        }
        return AcceptanceEnvironment::open(Path::new(&root), std::env::var_os("SIDERA_DEV_ISOLATED_LIBRARY_DIR").is_some()).map(Some);
    }
    #[cfg(not(debug_assertions))]
    Ok(None)
}

impl AcceptanceEnvironment {
    pub fn open(root: &Path, fixed_library_also_set: bool) -> Result<Self, String> {
        if fixed_library_also_set { return Err("SIDERA_ACCEPTANCE_CONFLICT_WITH_FIXED_LIBRARY".into()); }
        if !root.is_absolute() { return Err("SIDERA_ACCEPTANCE_ROOT_MUST_BE_ABSOLUTE".into()); }
        let root = root.canonicalize().map_err(|_| "SIDERA_ACCEPTANCE_ROOT_NOT_FOUND")?;
        if !root.is_dir() || fs::read_to_string(root.join(ROOT_MARKER)).ok().as_deref().map(str::trim) != Some(MARKER_VALUE) {
            return Err("SIDERA_ACCEPTANCE_ROOT_MARKER_REQUIRED".into());
        }
        let mut libraries = Vec::new();
        for (index, name) in LIBRARY_NAMES.iter().enumerate() {
            let expected = root.join(name);
            let path = expected.canonicalize().map_err(|_| "SIDERA_ACCEPTANCE_FIXTURE_DIRECTORY_REQUIRED")?;
            if !path.is_dir() || !same_path(&path, &expected)
                || fs::read_to_string(path.join(LIBRARY_MARKER)).ok().as_deref().map(str::trim) != Some(if index == 0 { "a" } else { "b" }) {
                return Err("SIDERA_ACCEPTANCE_FIXTURE_MARKER_OR_PATH_INVALID".into());
            }
            libraries.push(path);
        }
        Ok(Self { root, libraries: [libraries.remove(0), libraries.remove(0)] })
    }

    pub fn info(&self) -> AcceptanceInfo {
        AcceptanceInfo { root:self.root.to_string_lossy().into(),
            libraries:[self.libraries[0].to_string_lossy().into(), self.libraries[1].to_string_lossy().into()],
            project_ids:PROJECT_IDS.map(String::from) }
    }

    pub fn database_dir(&self, supplied: Option<&str>) -> Result<PathBuf, String> {
        let Some(supplied) = supplied.filter(|v| !v.trim().is_empty()) else { return Ok(self.libraries[0].clone()); };
        let path = Path::new(supplied.trim());
        if !path.is_absolute() { return Err("SIDERA_ACCEPTANCE_LIBRARY_MUST_BE_ABSOLUTE".into()); }
        let path = path.canonicalize().map_err(|_| "SIDERA_ACCEPTANCE_LIBRARY_NOT_FOUND")?;
        self.libraries.iter().find(|allowed| same_path(allowed, &path)).cloned()
            .ok_or_else(|| "SIDERA_ACCEPTANCE_LIBRARY_OUTSIDE_FIXTURES".into())
    }

    pub fn owned_directory(&self, name: &str) -> Result<PathBuf, String> {
        if !matches!(name, "webview-main" | "webview-institution" | "downloads" | "cache") {
            return Err("SIDERA_ACCEPTANCE_DIRECTORY_UNKNOWN".into());
        }
        let expected = self.root.join(name);
        if fs::symlink_metadata(&expected).is_err() {
            fs::create_dir(&expected).map_err(|_| "SIDERA_ACCEPTANCE_DIRECTORY_CREATE_FAILED")?;
        }
        let path = expected.canonicalize().map_err(|_| "SIDERA_ACCEPTANCE_DIRECTORY_UNAVAILABLE")?;
        if !same_path(&path, &expected) { return Err("SIDERA_ACCEPTANCE_DIRECTORY_ESCAPES_ROOT".into()); }
        Ok(path)
    }

    pub fn credential_namespace(&self) -> String {
        let digest = Sha256::digest(self.root.to_string_lossy().to_lowercase().as_bytes());
        format!("sidera-dev-acceptance-{:x}", digest)
    }

    /// Use the existing schema initializer, not a copied personal library/seed.
    /// Each library has exactly two synthetic records and no V20 snapshot.
    pub fn prepare_fixtures(&self) -> Result<(), String> {
        for (index, directory) in self.libraries.iter().enumerate() {
            let path = directory.join("research-hotspots-v7.sqlite");
            if path.exists() {
                if !same_path(&path.canonicalize().map_err(|_| "SIDERA_ACCEPTANCE_FIXTURE_UNAVAILABLE")?, &path) {
                    return Err("SIDERA_ACCEPTANCE_FIXTURE_FILE_ESCAPES_ROOT".into());
                }
                let connection = rusqlite::Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
                let count: i64 = connection.query_row("SELECT count(*) FROM papers WHERE id LIKE 'acceptance-%' AND project_id IN (?1,?2)", PROJECT_IDS, |r| r.get(0)).map_err(|e| e.to_string())?;
                let all: i64 = connection.query_row("SELECT count(*) FROM papers", [], |r| r.get(0)).map_err(|e| e.to_string())?;
                if count != 2 || all != 2 { return Err("SIDERA_ACCEPTANCE_EXISTING_FIXTURE_NOT_MINIMAL".into()); }
                continue;
            }
            research_hotspots_core::create_empty_library_atomically(&path, PROJECT_IDS[0])?;
            let mut connection = rusqlite::Connection::open(&path).map_err(|e| e.to_string())?;
            let transaction = connection.transaction().map_err(|e| e.to_string())?;
            for (project_index, project_id) in PROJECT_IDS.iter().enumerate() {
                let library = if index == 0 { "A" } else { "B" };
                let project = if project_index == 0 { "A" } else { "B" };
                transaction.execute("INSERT INTO papers(id,project_id,source,title,abstract,authors,categories,field,year,doi,created_at,updated_at,search_blob)
                    VALUES(?1,?2,'local',?3,?4,'Synthetic fixture','','acceptance',2026,?5,'2026-10-19','2026-10-19',?3)",
                    rusqlite::params![format!("acceptance-library-{library}-project-{project}"), project_id,
                    format!("Acceptance library {library} / project {project}"),
                    format!("Synthetic identity marker: library {library}, project {project}. Not a real paper."),
                    format!("10.0000/sidera.acceptance.{library}.{project}")]).map_err(|e| e.to_string())?;
            }
            transaction.commit().map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

fn same_path(a: &Path, b: &Path) -> bool {
    if cfg!(windows) { a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy()) } else { a == b }
}

/// Also fence subsystems whose inputs already carry a resolved library string.
pub fn validate_database_dir(supplied: &str) -> Result<(), String> {
    if let Some(environment) = environment()? { environment.database_dir(Some(supplied))?; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("sidera-acceptance-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
            fs::create_dir(&root).unwrap();
            fs::write(root.join(ROOT_MARKER), MARKER_VALUE).unwrap();
            for (name, marker) in LIBRARY_NAMES.iter().zip(["a", "b"]) {
                fs::create_dir(root.join(name)).unwrap();
                fs::write(root.join(name).join(LIBRARY_MARKER), marker).unwrap();
            }
            Self(root)
        }
    }
    impl Drop for Fixture { fn drop(&mut self) { fs::remove_dir_all(&self.0).unwrap(); } }
    #[test]
    fn acceptance_requires_absolute_marked_root_and_rejects_conflicting_mode() {
        assert!(AcceptanceEnvironment::open(Path::new("relative"), false).is_err());
        let fixture = Fixture::new();
        assert!(AcceptanceEnvironment::open(&fixture.0, true).unwrap_err().contains("CONFLICT"));
        fs::write(fixture.0.join(ROOT_MARKER), "wrong").unwrap();
        assert!(AcceptanceEnvironment::open(&fixture.0, false).is_err());
    }
    #[test]
    fn acceptance_only_allows_two_real_fixture_directories() {
        let fixture = Fixture::new(); let env = AcceptanceEnvironment::open(&fixture.0, false).unwrap();
        assert_eq!(env.database_dir(None).unwrap(), fixture.0.join("library-a").canonicalize().unwrap());
        assert_ne!(env.database_dir(None).unwrap(), env.database_dir(Some(&fixture.0.join("library-b").to_string_lossy())).unwrap());
        assert!(env.database_dir(Some(&fixture.0.to_string_lossy())).is_err());
        assert!(env.database_dir(Some(&std::env::temp_dir().to_string_lossy())).is_err());
        assert!(env.database_dir(Some("relative/library-a")).is_err());
        for name in ["webview-main", "webview-institution", "downloads", "cache"] {
            assert!(env.owned_directory(name).unwrap().starts_with(fixture.0.canonicalize().unwrap()));
        }
        assert_ne!(env.owned_directory("webview-main").unwrap(), env.owned_directory("webview-institution").unwrap());
        assert!(env.owned_directory("../outside").is_err());
    }
    #[test]
    fn acceptance_initialization_is_minimal_distinct_and_idempotent() {
        let fixture = Fixture::new(); let env = AcceptanceEnvironment::open(&fixture.0, false).unwrap();
        env.prepare_fixtures().unwrap(); env.prepare_fixtures().unwrap();
        for (index, directory) in env.libraries.iter().enumerate() {
            let connection = rusqlite::Connection::open_with_flags(directory.join("research-hotspots-v7.sqlite"), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
            assert_eq!(connection.query_row("SELECT count(*) FROM papers", [], |r| r.get::<_,i64>(0)).unwrap(), 2);
            let title: String = connection.query_row("SELECT title FROM papers WHERE project_id=?1", [PROJECT_IDS[0]], |r| r.get(0)).unwrap();
            assert!(title.contains(if index == 0 { "library A" } else { "library B" }));
            assert_eq!(connection.query_row("SELECT count(*) FROM v20_analysis_snapshots", [], |r| r.get::<_,i64>(0)).unwrap(), 0);
        }
    }
}
