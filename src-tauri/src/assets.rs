use crate::workspace::{error, now, Project, Result, Workspace};
use image::{ImageFormat, ImageReader, Limits};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    io::{self, Cursor, Read},
    path::{Path, PathBuf},
    sync::Mutex,
};
use uuid::Uuid;

const MAX_IMAGE_BYTES: u64 = 30 * 1024 * 1024;
const MAX_IMAGES: usize = 100;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: Uuid,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize)]
pub struct PendingFile {
    name: String,
    size: u64,
}

#[derive(Serialize)]
pub struct ImportBatch {
    id: Uuid,
    files: Vec<PendingFile>,
    truncated: bool,
}

#[derive(Default)]
pub struct Imports(Mutex<HashMap<Uuid, Vec<PathBuf>>>);

impl Imports {
    pub fn prepare(&self, paths: Vec<PathBuf>, folder: bool) -> Result<ImportBatch> {
        let more_paths = if folder {
            let root = paths.first().ok_or_else(|| error("폴더를 선택하세요."))?;
            let mut files = Vec::new();
            scan_folder(root, &mut files, 0)?;
            files
        } else {
            paths
        };
        let truncated = more_paths.len() > MAX_IMAGES;
        let paths: Vec<_> = more_paths.into_iter().take(MAX_IMAGES).collect();
        if paths.is_empty() {
            return Err(error("PNG, JPG 또는 WebP 이미지를 찾을 수 없습니다."));
        }
        let files = paths
            .iter()
            .map(|path| {
                let metadata = fs::metadata(path)?;
                if !metadata.is_file() || metadata.len() > MAX_IMAGE_BYTES {
                    return Err(error(format!(
                        "{} — 30MB 이하의 이미지 파일을 선택하세요.",
                        filename(path)
                    )));
                }
                Ok(PendingFile {
                    name: filename(path),
                    size: metadata.len(),
                })
            })
            .collect::<Result<_>>()?;
        let id = Uuid::new_v4();
        let mut batches = self
            .0
            .lock()
            .map_err(|_| error("가져오기를 다시 시작해 주세요."))?;
        batches.clear();
        batches.insert(id, paths);
        Ok(ImportBatch {
            id,
            files,
            truncated,
        })
    }

    pub fn take(&self, id: Uuid) -> Result<Vec<PathBuf>> {
        self.0
            .lock()
            .map_err(|_| error("가져오기를 다시 시작해 주세요."))?
            .remove(&id)
            .ok_or_else(|| error("가져올 파일을 다시 선택하세요."))
    }
}

fn scan_folder(path: &Path, files: &mut Vec<PathBuf>, depth: usize) -> Result<()> {
    if depth >= 20 {
        return Ok(());
    }
    let mut entries = fs::read_dir(path)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        if files.len() > MAX_IMAGES {
            break;
        }
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let kind = entry.file_type()?;
        let path = entry.path();
        if kind.is_dir() && entry.file_name() != "node_modules" && entry.file_name() != "target" {
            scan_folder(&path, files, depth + 1)?;
        } else if kind.is_file()
            && matches!(
                path.extension()
                    .map(|value| value.to_string_lossy().to_ascii_lowercase())
                    .as_deref(),
                Some("png" | "jpg" | "jpeg" | "webp")
            )
        {
            files.push(path);
        }
    }
    Ok(())
}

fn filename(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

pub fn list(connection: &Connection) -> Result<Vec<Asset>> {
    let mut query = connection.prepare(
        "SELECT id, name, mime, length(bytes), width, height FROM assets ORDER BY created_at, rowid",
    )?;
    let mut rows = query.query([])?;
    let mut assets = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        assets.push(Asset {
            id: id
                .parse()
                .map_err(|_| error("에셋 ID 형식이 올바르지 않습니다."))?,
            name: row.get(1)?,
            mime: row.get(2)?,
            size: row.get(3)?,
            width: row.get(4)?,
            height: row.get(5)?,
        });
    }
    Ok(assets)
}

pub fn read(connection: &Connection, id: Uuid, thumbnail: bool) -> Result<(String, Vec<u8>)> {
    let query = if thumbnail {
        "SELECT 'image/png', thumbnail FROM assets WHERE id=?1"
    } else {
        "SELECT mime, bytes FROM assets WHERE id=?1"
    };
    Ok(connection.query_row(query, [id.to_string()], |row| {
        Ok((row.get(0)?, row.get(1)?))
    })?)
}

pub fn import(
    workspace: &Workspace,
    project_id: Uuid,
    paths: Vec<PathBuf>,
    screens: bool,
) -> Result<(Project, Vec<Asset>)> {
    workspace.change(project_id, |transaction, project| {
        let mut imported = Vec::with_capacity(paths.len());
        for path in paths {
            let name = filename(&path);
            let file = fs::File::open(&path)?;
            let mut bytes = Vec::new();
            file.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes)?;
            if bytes.len() as u64 > MAX_IMAGE_BYTES {
                return Err(error(format!("{name} — 30MB 이하의 이미지를 선택하세요.")));
            }
            let asset = insert(transaction, name, &bytes)?;
            imported.push(asset);
        }
        if screens {
            project.flow.add_assets(&imported)?;
        }
        let target = if screens { "화면" } else { "이미지" };
        project.record(format!("{target} {}개를 가져왔습니다.", imported.len()));
        Ok(imported)
    })
}

pub fn seed(connection: &Connection) -> Result<Vec<Asset>> {
    let images: [(&str, &[u8]); 8] = [
        ("로그인.png", include_bytes!("../samples/0.png")),
        ("회원가입.png", include_bytes!("../samples/1.png")),
        ("대시보드.png", include_bytes!("../samples/2.png")),
        ("프로필.png", include_bytes!("../samples/3.png")),
        ("설정.png", include_bytes!("../samples/4.png")),
        ("도움말.png", include_bytes!("../samples/5.png")),
        ("거래 내역.png", include_bytes!("../samples/6.png")),
        ("온보딩.png", include_bytes!("../samples/7.png")),
    ];
    images
        .into_iter()
        .map(|(name, bytes)| insert(connection, name.to_owned(), bytes))
        .collect()
}

fn insert(connection: &Connection, name: String, bytes: &[u8]) -> Result<Asset> {
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mime = match reader.format() {
        Some(ImageFormat::Png) => "image/png",
        Some(ImageFormat::Jpeg) => "image/jpeg",
        Some(ImageFormat::WebP) => "image/webp",
        _ => return Err(error(format!("{name} — 지원하지 않는 이미지 형식입니다."))),
    };
    let mut limits = Limits::default();
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    limits.max_alloc = Some(150 * 1024 * 1024);
    reader.limits(limits);
    let image = reader
        .decode()
        .map_err(|failure| error(format!("{name} — {failure}")))?;
    let mut thumbnail = Cursor::new(Vec::new());
    image
        .thumbnail(480, 480)
        .write_to(&mut thumbnail, ImageFormat::Png)
        .map_err(|failure| error(failure.to_string()))?;
    let asset = Asset {
        id: Uuid::new_v4(),
        name,
        mime: mime.to_owned(),
        size: bytes.len() as u64,
        width: image.width(),
        height: image.height(),
    };
    connection.execute(
        "INSERT INTO assets (id, name, mime, width, height, bytes, thumbnail, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            asset.id.to_string(),
            asset.name,
            asset.mime,
            asset.width,
            asset.height,
            bytes,
            thumbnail.into_inner(),
            now()
        ],
    )?;
    Ok(asset)
}

pub fn delete(workspace: &Workspace, project_id: Uuid, id: Uuid) -> Result<Project> {
    workspace
        .change(project_id, |transaction, project| {
            let name: String = transaction.query_row(
                "SELECT name FROM assets WHERE id=?1",
                [id.to_string()],
                |row| row.get(0),
            )?;
            transaction.execute("DELETE FROM assets WHERE id=?1", [id.to_string()])?;
            let mut changed = false;
            for screen in &mut project.flow.screens {
                if screen.asset_id == Some(id) {
                    screen.asset_id = None;
                    changed = true;
                }
            }
            if changed {
                project.flow.invalidate();
            }
            project.record(format!("{name} 에셋을 삭제했습니다."));
            Ok(())
        })
        .map(|(project, ())| project)
}
