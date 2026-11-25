use crate::workspace::{error, Result};
use serde::Serialize;
use std::{fs, io::Write, path::PathBuf, sync::Mutex};
use uuid::Uuid;

#[derive(Default)]
pub struct Exports(Mutex<Option<(Uuid, PathBuf)>>);

#[derive(Serialize)]
pub struct Destination {
    id: Uuid,
    exists: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SaveOutcome {
    Saved,
    Exists,
}

impl Exports {
    pub fn prepare(&self, folder: PathBuf, filename: &str) -> Result<Destination> {
        if filename.is_empty()
            || filename.len() > 100
            || filename.starts_with('.')
            || !filename
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
            || !filename
                .rsplit_once('.')
                .is_some_and(|(_, extension)| matches!(extension, "css" | "json"))
        {
            return Err(error("지원하지 않는 내보내기 파일 이름입니다."));
        }
        let path = folder.canonicalize()?.join(filename);
        let id = Uuid::new_v4();
        let exists = existing_file(&path)?;
        *self
            .0
            .lock()
            .map_err(|_| error("저장할 폴더를 다시 선택하세요."))? = Some((id, path));
        Ok(Destination { id, exists })
    }

    pub fn save(&self, destination: Uuid, content: &str, overwrite: bool) -> Result<SaveOutcome> {
        if content.len() > 12 * 1024 * 1024 {
            return Err(error("내보낼 파일이 너무 큽니다."));
        }
        let mut pending = self
            .0
            .lock()
            .map_err(|_| error("저장할 폴더를 다시 선택하세요."))?;
        let (_, path) = pending
            .as_ref()
            .filter(|(id, _)| *id == destination)
            .ok_or_else(|| error("저장할 폴더를 다시 선택하세요."))?;
        if existing_file(path)? && !overwrite {
            return Ok(SaveOutcome::Exists);
        }
        let mut file = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
        file.write_all(content.as_bytes())?;
        file.as_file().sync_all()?;
        if overwrite {
            file.persist(path).map_err(|failure| failure.error)?;
        } else if let Err(failure) = file.persist_noclobber(path) {
            if failure.error.kind() == std::io::ErrorKind::AlreadyExists {
                return Ok(SaveOutcome::Exists);
            }
            return Err(failure.error.into());
        }
        *pending = None;
        Ok(SaveOutcome::Saved)
    }
}

fn existing_file(path: &std::path::Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => Ok(true),
        Ok(_) => Err(error("저장 이름과 같은 폴더 또는 심볼릭 링크가 있습니다.")),
        Err(failure) if failure.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(failure) => Err(failure.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_explicit_overwrite_and_rejects_path_components() {
        let folder = tempfile::tempdir().unwrap();
        let exports = Exports::default();
        let target = folder.path().join("tokens.css");
        fs::write(&target, "first").unwrap();
        assert!(exports
            .prepare(folder.path().to_owned(), "../tokens.css")
            .is_err());
        let destination = exports
            .prepare(folder.path().to_owned(), "tokens.css")
            .unwrap();
        assert!(destination.exists);
        assert!(matches!(
            exports.save(destination.id, "second", false).unwrap(),
            SaveOutcome::Exists
        ));
        assert_eq!(fs::read_to_string(&target).unwrap(), "first");
        assert!(matches!(
            exports.save(destination.id, "second", true).unwrap(),
            SaveOutcome::Saved
        ));
        assert_eq!(fs::read_to_string(&target).unwrap(), "second");
    }
}
