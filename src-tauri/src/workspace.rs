use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub const PROJECT_FILE: &str = "delvo.sqlite";
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Message(String),
    #[error("파일에 접근할 수 없습니다. {0}")]
    Io(#[from] io::Error),
    #[error("로컬 저장소에 접근할 수 없습니다. {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("프로젝트 데이터 형식을 읽을 수 없습니다. {0}")]
    Json(#[from] serde_json::Error),
}

pub fn error(message: impl Into<String>) -> Error {
    Error::Message(message.into())
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    message: String,
    time: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub platform: Platform,
    pub updated_at: u64,
    #[serde(default)]
    pub sample: bool,
    #[serde(default)]
    pub activities: Vec<Activity>,
    #[serde(default)]
    pub colors: crate::color::ColorData,
    #[serde(default)]
    pub flow: crate::flow::Flow,
    #[serde(default)]
    pub layout: crate::responsive::Rules,
    #[serde(default)]
    pub source: Option<crate::source::SourceLink>,
}

impl Default for Project {
    fn default() -> Self {
        Self {
            id: Uuid::new_v4(),
            name: String::new(),
            description: String::new(),
            platform: Platform::Web,
            updated_at: now(),
            sample: false,
            activities: Vec::new(),
            colors: crate::color::ColorData::default(),
            flow: crate::flow::Flow::default(),
            layout: crate::responsive::Rules::default(),
            source: None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Web,
    Mobile,
    Desktop,
    Multi,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetails {
    name: String,
    description: String,
    platform: Platform,
    #[serde(default)]
    sample: bool,
}

impl ProjectDetails {
    fn apply(self, project: &mut Project) -> Result<()> {
        let name = self.name.trim();
        if name.is_empty() || name.chars().count() > 80 {
            return Err(error("프로젝트 이름을 1~80자로 입력하세요."));
        }
        if self.description.chars().count() > 500 {
            return Err(error("프로젝트 설명은 500자까지 입력할 수 있습니다."));
        }
        project.name = name.to_owned();
        project.description = self.description.trim().to_owned();
        project.platform = self.platform;
        Ok(())
    }
}

impl Project {
    pub fn record(&mut self, message: impl Into<String>) {
        self.updated_at = now();
        self.activities.insert(
            0,
            Activity {
                message: message.into(),
                time: self.updated_at,
            },
        );
        self.activities.truncate(40);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectEntry {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub platform: Platform,
    pub path: PathBuf,
    pub opened_at: u64,
    pub available: bool,
    pub sample: bool,
    pub token_count: usize,
    pub screen_count: usize,
}

#[derive(Debug, Serialize)]
pub struct OpenProject {
    pub project: Project,
    pub path: PathBuf,
}

pub struct Workspace {
    root: PathBuf,
    registry: Mutex<Connection>,
}

impl Workspace {
    pub fn new(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(root.join("projects"))?;
        let registry = Connection::open(root.join("workspace.sqlite"))?;
        registry.execute_batch(
            "PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, opened_at INTEGER NOT NULL,
                name TEXT NOT NULL, description TEXT NOT NULL, platform TEXT NOT NULL,
                sample INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS source_folders (
                project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
                path TEXT NOT NULL
            );",
        )?;
        Ok(Self {
            root,
            registry: Mutex::new(registry),
        })
    }

    pub fn authorize_source(&self, id: Uuid, folder: &Path) -> Result<()> {
        let registry = self.registry()?;
        registry.execute(
            "INSERT INTO source_folders (project_id, path) VALUES (?1, ?2)
             ON CONFLICT(project_id) DO UPDATE SET path=excluded.path",
            params![
                id.to_string(),
                folder
                    .to_str()
                    .ok_or_else(|| error("지원하지 않는 소스 폴더 경로입니다."))?
            ],
        )?;
        Ok(())
    }

    pub fn source_folder(&self, id: Uuid) -> Result<PathBuf> {
        let registry = self.registry()?;
        registry
            .query_row(
                "SELECT path FROM source_folders WHERE project_id=?1",
                [id.to_string()],
                |row| row.get::<_, String>(0).map(PathBuf::from),
            )
            .optional()?
            .ok_or_else(|| error("소스 코드 폴더를 다시 선택하세요."))
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn registry(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.registry
            .lock()
            .map_err(|_| error("작업 공간을 다시 열어 주세요."))
    }

    fn register(registry: &Connection, path: &Path, project: &Project) -> Result<()> {
        let id = project.id.to_string();
        let previous: Option<PathBuf> = registry
            .query_row("SELECT path FROM projects WHERE id = ?1", [&id], |row| {
                row.get::<_, String>(0).map(PathBuf::from)
            })
            .optional()?;
        if previous
            .as_deref()
            .is_some_and(|previous| previous != path && previous.join(PROJECT_FILE).is_file())
        {
            return Err(error("같은 프로젝트의 다른 사본이 이미 등록되어 있습니다."));
        }
        registry.execute(
            "INSERT INTO projects (id, path, opened_at, name, description, platform, sample)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET path=excluded.path, opened_at=excluded.opened_at,
             name=excluded.name, description=excluded.description, platform=excluded.platform, sample=excluded.sample",
            params![id, path.to_str().ok_or_else(|| error("지원하지 않는 폴더 경로입니다."))?,
                now(), project.name, project.description, serde_json::to_string(&project.platform)?, project.sample],
        )?;
        Ok(())
    }

    pub fn list(&self) -> Result<Vec<ProjectEntry>> {
        let registry = self.registry()?;
        let mut query = registry.prepare(
            "SELECT id, path, opened_at, name, description, platform, sample FROM projects ORDER BY opened_at DESC, name",
        )?;
        let mut rows = query.query([])?;
        let mut entries = Vec::new();
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let path = PathBuf::from(row.get::<_, String>(1)?);
            let platform: String = row.get(5)?;
            let project = open_database(&path)
                .and_then(|connection| read_project(&connection))
                .ok();
            entries.push(ProjectEntry {
                id: id
                    .parse()
                    .map_err(|_| error("프로젝트 ID 형식이 올바르지 않습니다."))?,
                available: project
                    .as_ref()
                    .is_some_and(|project| project.id.to_string() == id),
                path,
                opened_at: row.get(2)?,
                name: row.get(3)?,
                description: row.get(4)?,
                platform: serde_json::from_str(&platform)?,
                sample: row.get(6)?,
                screen_count: project
                    .as_ref()
                    .map_or(0, |project| project.flow.screens.len()),
                token_count: project
                    .as_ref()
                    .map_or(0, |project| project.colors.token_count()),
            });
        }
        Ok(entries)
    }

    pub fn create(&self, details: ProjectDetails) -> Result<OpenProject> {
        let mut project = Project {
            sample: details.sample,
            ..Project::default()
        };
        details.apply(&mut project)?;
        project.record("프로젝트를 만들었습니다.");
        let registry = self.registry()?;
        let path = self.root.join("projects").join(project.id.to_string());
        let directory = tempfile::Builder::new()
            .prefix(".project-")
            .tempdir_in(self.root.join("projects"))?;
        {
            let connection = Connection::open(directory.path().join(PROJECT_FILE))?;
            connection.execute_batch(
                "PRAGMA application_id = 1145392214;
                 CREATE TABLE project (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), data TEXT NOT NULL);
                 CREATE TABLE assets (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL,
                    width INTEGER NOT NULL, height INTEGER NOT NULL, bytes BLOB NOT NULL,
                    thumbnail BLOB NOT NULL, created_at INTEGER NOT NULL
                 );",
            )?;
            if project.sample {
                let images = crate::assets::seed(&connection)?;
                project.colors = crate::color::ColorData::seed();
                project.flow.seed(&images)?;
                project.record(format!("샘플 이미지 {}개를 추가했습니다.", images.len()));
            }
            write_project(&connection, &project)?;
        }
        self.install(&registry, directory, path, project)
    }

    fn install(
        &self,
        registry: &Connection,
        directory: tempfile::TempDir,
        path: PathBuf,
        project: Project,
    ) -> Result<OpenProject> {
        fs::rename(directory.path(), &path)?;
        if let Err(failure) = Self::register(registry, &path, &project) {
            let _ = fs::remove_file(path.join(PROJECT_FILE));
            let _ = fs::remove_dir(&path);
            return Err(failure);
        }
        Ok(OpenProject { project, path })
    }

    pub fn backup(&self, id: Uuid, destination: PathBuf) -> Result<PathBuf> {
        let parent = destination.canonicalize()?;
        let backup = parent.join(format!("delvo-backup-{}", Uuid::new_v4()));
        self.read(id, |connection, _| {
            let staging = tempfile::Builder::new()
                .prefix(".delvo-backup-")
                .tempdir_in(&parent)?;
            vacuum_into(connection, &staging.path().join(PROJECT_FILE))?;
            fs::rename(staging.path(), &backup)?;
            Ok(backup)
        })
    }

    pub fn restore(&self, folder: PathBuf) -> Result<OpenProject> {
        let source = open_database_mode(
            &folder.canonicalize()?,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        let mut project = read_project(&source)?;
        let registry = self.registry()?;
        let directory = tempfile::Builder::new()
            .prefix(".project-")
            .tempdir_in(self.root.join("projects"))?;
        vacuum_into(&source, &directory.path().join(PROJECT_FILE))?;
        project.id = Uuid::new_v4();
        let short_name: String = project.name.chars().take(72).collect();
        project.name = format!("{short_name} 복원본");
        project.record("백업에서 프로젝트를 복원했습니다.");
        {
            let restored = open_database(directory.path())?;
            write_project(&restored, &project)?;
        }
        let path = self.root.join("projects").join(project.id.to_string());
        self.install(&registry, directory, path, project)
    }

    pub fn open_folder(&self, folder: PathBuf) -> Result<OpenProject> {
        let path = folder.canonicalize()?;
        let registry = self.registry()?;
        let connection = open_database(&path)?;
        let project = read_project(&connection)?;
        Self::register(&registry, &path, &project)?;
        Ok(OpenProject { project, path })
    }

    pub fn open(&self, id: Uuid) -> Result<OpenProject> {
        let registry = self.registry()?;
        let path = find_path(&registry, id)?;
        let connection = open_database(&path)?;
        let project = read_project(&connection)?;
        if project.id != id {
            return Err(error(
                "다른 프로젝트가 이 경로에 있습니다. 폴더에서 다시 열어 주세요.",
            ));
        }
        Self::register(&registry, &path, &project)?;
        Ok(OpenProject { project, path })
    }

    pub fn read<T>(
        &self,
        id: Uuid,
        operation: impl FnOnce(&Connection, &Project) -> Result<T>,
    ) -> Result<T> {
        let registry = self.registry()?;
        let path = find_path(&registry, id)?;
        let connection = open_database(&path)?;
        let project = read_project(&connection)?;
        if project.id != id {
            return Err(error("프로젝트 폴더가 변경되었습니다."));
        }
        operation(&connection, &project)
    }

    pub fn change<T>(
        &self,
        id: Uuid,
        operation: impl FnOnce(&Transaction<'_>, &mut Project) -> Result<T>,
    ) -> Result<(Project, T)> {
        let registry = self.registry()?;
        let path = find_path(&registry, id)?;
        let mut connection = open_database(&path)?;
        let transaction =
            connection.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let mut project = read_project(&transaction)?;
        if project.id != id {
            return Err(error("프로젝트 폴더가 변경되었습니다."));
        }
        let value = operation(&transaction, &mut project)?;
        write_project(&transaction, &project)?;
        transaction.commit()?;
        Ok((project, value))
    }

    pub fn update(&self, id: Uuid, details: ProjectDetails) -> Result<Project> {
        let (project, _) = self.change(id, |_, project| {
            details.apply(project)?;
            project.record("프로젝트 정보를 변경했습니다.");
            Ok(())
        })?;
        let registry = self.registry()?;
        Self::register(&registry, &find_path(&registry, id)?, &project)?;
        Ok(project)
    }

    pub fn delete(&self, id: Uuid) -> Result<()> {
        let registry = self.registry()?;
        let path = find_path(&registry, id)?;
        if path.join(PROJECT_FILE).exists() {
            let connection = open_database(&path)?;
            if read_project(&connection)?.id != id {
                return Err(error("프로젝트 폴더가 변경되었습니다."));
            }
            drop(connection);
            fs::remove_file(path.join(PROJECT_FILE))?;
            if path.parent() == Some(self.root.join("projects").as_path()) {
                let _ = fs::remove_dir(path);
            }
        }
        registry.execute("DELETE FROM projects WHERE id = ?1", [id.to_string()])?;
        Ok(())
    }
}

fn find_path(registry: &Connection, id: Uuid) -> Result<PathBuf> {
    registry
        .query_row(
            "SELECT path FROM projects WHERE id = ?1",
            [id.to_string()],
            |row| row.get::<_, String>(0).map(PathBuf::from),
        )
        .optional()?
        .ok_or_else(|| error("등록된 프로젝트를 찾을 수 없습니다."))
}

fn open_database(path: &Path) -> Result<Connection> {
    open_database_mode(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)
}

fn open_database_mode(path: &Path, flags: rusqlite::OpenFlags) -> Result<Connection> {
    let file = path.join(PROJECT_FILE);
    if !fs::symlink_metadata(&file).is_ok_and(|metadata| metadata.is_file()) {
        return Err(error("폴더에서 DELVO 프로젝트 파일을 찾을 수 없습니다."));
    }
    let connection = Connection::open_with_flags(file, flags)?;
    connection.execute_batch("PRAGMA trusted_schema = OFF")?;
    let application_id: u32 =
        connection.query_row("PRAGMA application_id", [], |row| row.get(0))?;
    if application_id != 1145392214 {
        return Err(error("DELVO 프로젝트 파일 형식이 아닙니다."));
    }
    Ok(connection)
}

fn read_project(connection: &Connection) -> Result<Project> {
    let data: String =
        connection.query_row("SELECT data FROM project WHERE singleton = 1", [], |row| {
            row.get(0)
        })?;
    Ok(serde_json::from_str(&data)?)
}

fn write_project(connection: &Connection, project: &Project) -> Result<()> {
    connection.execute(
        "INSERT INTO project (singleton, data) VALUES (1, ?1) ON CONFLICT(singleton) DO UPDATE SET data=excluded.data",
        [serde_json::to_string(project)?],
    )?;
    Ok(())
}

fn vacuum_into(connection: &Connection, target: &Path) -> Result<()> {
    let path = target
        .to_str()
        .ok_or_else(|| error("지원하지 않는 백업 폴더 경로입니다."))?;
    connection.execute("VACUUM INTO ?1", [path])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reopens_and_restores_a_separate_copy_with_duplicate_assets_intact() {
        let root = tempfile::tempdir().unwrap();
        let destination = tempfile::tempdir().unwrap();
        let path = root.path().join("workspace");
        let workspace = Workspace::new(path.clone()).unwrap();
        let sample = workspace
            .create(ProjectDetails {
                name: "FinFlow".into(),
                description: String::new(),
                platform: Platform::Mobile,
                sample: true,
            })
            .unwrap();
        let id = sample.project.id;
        let image = workspace
            .read(id, |connection, _| crate::assets::list(connection))
            .unwrap()[0]
            .id;
        let thumbnail = workspace
            .read(id, |connection, _| {
                crate::assets::read(connection, image, true)
            })
            .unwrap();
        let backup = workspace.backup(id, destination.path().to_owned()).unwrap();
        drop(workspace);
        let workspace = Workspace::new(path).unwrap();
        let reopened = workspace.open(id).unwrap();
        assert_eq!(reopened.project.flow.screens.len(), 6);
        let preview = crate::flow::arrange(&reopened.project.flow);
        assert_eq!(preview.before.crossings, 1);
        assert_eq!(preview.after.crossings, 0);
        assert_eq!(preview.after.edge_node_hits, 0);
        let restored = workspace.restore(backup).unwrap();
        assert_ne!(restored.project.id, id);
        let restored_image = workspace
            .read(restored.project.id, |connection, _| {
                crate::assets::read(connection, image, true)
            })
            .unwrap();
        assert_eq!(restored_image, thumbnail);
        crate::assets::delete(&workspace, restored.project.id, image).unwrap();
        assert!(workspace
            .read(id, |connection, _| crate::assets::read(
                connection, image, true
            ))
            .is_ok());
        let restored = workspace.open(restored.project.id).unwrap();
        assert_eq!(restored.project.flow.screens.len(), 6);
        assert_eq!(restored.project.flow.screens[0].asset_id, None);
    }
}
