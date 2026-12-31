use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use tempfile::NamedTempFile;

pub const MAX_BYTES: usize = 32 * 1024 * 1024;
const PRESET: &str = "环绕箭头骨.json";
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize)]
pub struct Library {
    projects: Vec<Entry>,
    presets: Vec<Entry>,
}

#[derive(Serialize)]
struct Entry {
    name: String,
    modified: u128,
    data: Option<Value>,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn validate(name: &str) -> Result<()> {
    let first = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_uppercase();
    let reserved = matches!(
        first.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|p| {
        first
            .strip_prefix(p)
            .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
    });
    if name.trim().is_empty()
        || name.ends_with(['.', ' '])
        || reserved
        || name.encode_utf16().count() > 230
        || name
            .chars()
            .any(|ch| ch.is_control() || r#"<>:"/\|?*"#.contains(ch))
    {
        return Err(format!("无效的文件名 {name}"));
    }
    Ok(())
}

fn folder(root: &Path, name: &str) -> Result<PathBuf> {
    validate(name)?;
    let dir = root.join(name);
    fs::create_dir_all(&dir).map_err(message)?;
    let info = fs::symlink_metadata(&dir).map_err(message)?;
    if !info.is_dir()
        || dir.canonicalize().map_err(message)?.parent()
            != Some(root.canonicalize().map_err(message)?.as_path())
    {
        return Err("无法使用此项目库目录".into());
    }
    Ok(dir)
}

fn temporary(dir: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    if bytes.len() > MAX_BYTES {
        return Err("文件超过 32 MiB".into());
    }
    let mut file = NamedTempFile::new_in(dir).map_err(message)?;
    file.write_all(bytes).map_err(message)?;
    file.as_file().sync_all().map_err(message)?;
    Ok(file)
}

pub fn replace(path: &Path, bytes: &[u8]) -> Result<()> {
    let dir = path.parent().ok_or("未找到目标目录")?;
    temporary(dir, bytes)?.persist(path).map_err(message)?;
    Ok(())
}

pub fn decode(data: &str) -> Result<Vec<u8>> {
    if data.len() > MAX_BYTES.div_ceil(3) * 4 {
        return Err("文件超过 32 MiB".into());
    }
    let bytes = STANDARD.decode(data).map_err(message)?;
    if bytes.len() > MAX_BYTES {
        return Err("文件超过 32 MiB".into());
    }
    Ok(bytes)
}

fn read_json(path: &Path, meta: &fs::Metadata) -> Result<Value> {
    if !meta.is_file() {
        return Err("项目或预设的名称和格式无效".into());
    }
    if meta.len() > MAX_BYTES as u64 {
        return Err("文件超过 32 MiB".into());
    }
    let text = fs::read_to_string(path).map_err(message)?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(message)
}

pub fn read_project(root: &Path, name: &str) -> Result<Value> {
    validate(name)?;
    if !name.to_ascii_lowercase().ends_with(".json") {
        return Err("项目或预设的名称和格式无效".into());
    }
    let path = folder(root, "projects")?.join(name);
    let meta = fs::symlink_metadata(&path).map_err(message)?;
    read_json(&path, &meta)
}

fn entries(dir: &Path, include_data: bool) -> Result<Vec<Entry>> {
    let mut items = Vec::new();
    for entry in fs::read_dir(dir).map_err(message)? {
        let entry = entry.map_err(message)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.to_ascii_lowercase().ends_with(".json")
            || !entry.file_type().map_err(message)?.is_file()
        {
            continue;
        }
        let meta = entry.metadata().map_err(message)?;
        let modified = meta
            .modified()
            .ok()
            .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
            .unwrap_or_default()
            .as_millis();
        let data = if include_data {
            read_json(&entry.path(), &meta).ok()
        } else {
            None
        };
        items.push(Entry {
            name,
            modified,
            data,
        });
    }
    items.sort_by(|a, b| {
        b.modified
            .cmp(&a.modified)
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(items)
}

pub fn list(root: &Path) -> Result<Library> {
    let projects = folder(root, "projects")?;
    let first_run = !root.join("presets").exists();
    let presets = folder(root, "presets")?;
    if first_run {
        temporary(&presets, include_bytes!("../../presets/环绕箭头骨.json"))?
            .persist_noclobber(presets.join(PRESET))
            .map_err(message)?;
    }
    Ok(Library {
        // Only one project opens at startup. Its schema is checked by the editor,
        // which can request the next candidate if the latest one is invalid.
        projects: entries(&projects, false)?,
        presets: entries(&presets, true)?,
    })
}

pub fn save(root: &Path, category: &str, name: &str, data: &Value) -> Result<()> {
    validate(name)?;
    if !matches!(category, "projects" | "presets")
        || !name.to_ascii_lowercase().ends_with(".json")
        || !data.is_object()
    {
        return Err("项目或预设的名称和格式无效".into());
    }
    let bytes = serde_json::to_vec_pretty(data).map_err(message)?;
    replace(&folder(root, category)?.join(name), &bytes)
}

pub fn store(root: &Path, project: &str, name: &str, bytes: &[u8]) -> Result<String> {
    validate(name)?;
    let dir = folder(&folder(root, "asset")?, project)?;
    let path = Path::new(name);
    let stem = path.file_stem().ok_or("缺少文件名")?.to_string_lossy();
    let suffix = &name[stem.len()..];
    let mut file = temporary(&dir, bytes)?;
    let mut target = name.to_owned();
    for count in 1..=10000 {
        match file.persist_noclobber(dir.join(&target)) {
            Ok(_) => return Ok(target),
            Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => {
                file = error.file;
                target = format!("{stem}-{count}{suffix}");
            }
            Err(error) => return Err(message(error)),
        }
    }
    Err("同名文件过多".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn library_roundtrip_and_invalid_entries() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert_eq!(list(root).unwrap().presets.len(), 1);
        save(root, "projects", "弹幕.json", &json!({"id":1})).unwrap();
        save(root, "projects", "弹幕.json", &json!({"id":2})).unwrap();
        save(root, "presets", PRESET, &json!({"custom":true})).unwrap();
        fs::write(root.join("projects/broken.json"), "{").unwrap();
        let lib = list(root).unwrap();
        assert_eq!(lib.projects.len(), 2);
        assert!(lib.projects.iter().all(|e| e.data.is_none()));
        assert!(read_project(root, "broken.json").is_err());
        assert_eq!(read_project(root, "弹幕.json").unwrap(), json!({"id":2}));
        assert_eq!(lib.presets[0].data, Some(json!({"custom":true})));
    }

    #[test]
    fn project_reader_supports_bom_and_limits_file_size() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let projects = folder(root, "projects").unwrap();
        fs::write(projects.join("bom.JSON"), "\u{feff}{}").unwrap();
        assert_eq!(read_project(root, "bom.JSON").unwrap(), json!({}));
        let file = fs::File::create(projects.join("big.json")).unwrap();
        file.set_len(MAX_BYTES as u64 + 1).unwrap();
        assert_eq!(
            read_project(root, "big.json").unwrap_err(),
            "文件超过 32 MiB"
        );
        fs::create_dir(projects.join("folder.json")).unwrap();
        assert!(read_project(root, "folder.json").is_err());
        assert!(read_project(root, "../test.json").is_err());
        assert!(read_project(root, "file.txt").is_err());
    }

    #[test]
    fn keep_library_paths_scoped() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "",
            "..",
            "../test.json",
            "a\\b.json",
            "COM1.json",
            "NUL.txt",
            "test.",
            "bad:",
            "AUX .jpg",
        ] {
            assert!(validate(name).is_err(), "{name}");
        }
        assert!(save(dir.path(), "other", "file.json", &json!({})).is_err());
        assert!(save(dir.path(), "projects", "file.exe", &json!({})).is_err());
        assert!(store(dir.path(), "..", "file.jpg", &[]).is_err());
        assert!(decode("???").is_err());
    }

    #[test]
    fn importing_twice_preserves_original_asset() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert_eq!(store(root, "demo", "音效.wav", b"a").unwrap(), "音效.wav");
        assert_eq!(store(root, "demo", "音效.wav", b"b").unwrap(), "音效-1.wav");
        assert_eq!(fs::read(root.join("asset/demo/音效.wav")).unwrap(), b"a");
    }
}
