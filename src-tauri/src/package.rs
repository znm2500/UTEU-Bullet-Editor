//! GameMaker local asset packages. Files are written directly into the archive, never extracted.
use crate::library::MAX_BYTES;
use std::{
    collections::BTreeMap,
    io::{Cursor, Write},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

type Files = BTreeMap<String, String>;

fn valid_file(path: &str) -> bool {
    let parts: Vec<_> = path.split('/').collect();
    let safe = |name: &str| {
        !name.is_empty()
            && name.len() <= 96
            && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
    };
    match parts.as_slice() {
        ["metadata.json"] => true,
        [file] => file
            .rsplit_once('.')
            .is_some_and(|(stem, ext)| safe(stem) && matches!(ext, "yyp" | "resource_order")),
        ["objects" | "scripts", dir, file] => {
            safe(dir)
                && file
                    .rsplit_once('.')
                    .is_some_and(|(stem, ext)| safe(stem) && matches!(ext, "yy" | "gml"))
        }
        _ => false,
    }
}

pub fn create(name: &str, files: Files) -> Result<Vec<u8>, String> {
    if !valid_file(&format!("{name}.yyp"))
        || !name.starts_with("uteu_")
        || name.contains('/')
        || !files.contains_key("metadata.json")
        || !files.contains_key(&format!("{name}.yyp"))
        || !files.contains_key(&format!("scripts/scr_{name}/scr_{name}.gml"))
        || files.len() > 32
        || !files.keys().all(|p| valid_file(p))
    {
        return Err("无效的 GameMaker 资源清单".into());
    }
    if files.values().map(String::len).sum::<usize>() > MAX_BYTES {
        return Err("资源包超过 32 MiB".into());
    }
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mut manifest = String::from("<?xml version=\"1.0\" encoding=\"utf-8\"?>\r\n<files>\r\n");
    // Match the file checksums and Windows path separators in ProjectTool's yymanifest.xml.
    for (path, text) in files {
        let digest = md5::compute(text.as_bytes());
        manifest.push_str(&format!(
            "\t<file md5=\"{digest:X}\">{}</file>\r\n",
            path.replace('/', "\\")
        ));
        zip.start_file(path, opts).map_err(|e| e.to_string())?;
        zip.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    }
    manifest.push_str("</files>");
    zip.start_file("yymanifest.xml", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(manifest.as_bytes())
        .map_err(|e| e.to_string())?;
    let bytes = zip.finish().map_err(|e| e.to_string())?.into_inner();
    if bytes.len() > MAX_BYTES {
        return Err("资源包超过 32 MiB".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn sample() -> Files {
        [
            ("metadata.json", "{}"),
            ("uteu_wave.yyp", "{}"),
            (
                "scripts/scr_uteu_wave/scr_uteu_wave.gml",
                "// 弹幕\nfunction scr_uteu_wave() {}",
            ),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect()
    }
    #[test]
    fn archive_preserves_gml_and_checksums() {
        let bytes = create("uteu_wave", sample()).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut manifest = String::new();
        zip.by_name("yymanifest.xml")
            .unwrap()
            .read_to_string(&mut manifest)
            .unwrap();
        for (file, body) in sample() {
            let mut actual = String::new();
            zip.by_name(&file)
                .unwrap()
                .read_to_string(&mut actual)
                .unwrap();
            assert_eq!(actual, body);
            assert!(manifest.contains(&format!(
                "md5=\"{:X}\">{}</file>",
                md5::compute(body),
                file.replace('/', "\\")
            )));
        }
    }
    #[test]
    fn reject_incomplete_or_unsafe_paths() {
        for p in [
            "../escape.gml",
            "scripts/../x.gml",
            "objects/aa/bb/cc.yy",
            "arbitrary.exe",
            "scripts/xx/a&b.yy",
            "C:\\outside.gml",
        ] {
            let mut files = sample();
            files.insert(p.into(), "".into());
            assert!(create("uteu_wave", files).is_err());
        }
        assert!(create("uteu_other", sample()).is_err());
    }
}
