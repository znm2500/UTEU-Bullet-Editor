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
    let guid = |value: &str| {
        value.len() == 36
            && value.bytes().enumerate().all(|(i, c)| {
                if matches!(i, 8 | 13 | 18 | 23) {
                    c == b'-'
                } else {
                    c.is_ascii_hexdigit()
                }
            })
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
        ["animcurves", dir, file] => safe(dir) && file.strip_suffix(".yy") == Some(*dir),
        ["sprites", dir, file] => {
            safe(dir)
                && (file.strip_suffix(".yy") == Some(*dir)
                    || file.strip_suffix(".png").is_some_and(guid))
        }
        ["sprites", dir, "layers", frame, file] => {
            safe(dir) && guid(frame) && file.strip_suffix(".png").is_some_and(guid)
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
        || files.len() > 4096
        || !files.keys().all(|p| valid_file(p))
    {
        return Err("无效的 GameMaker 资源清单".into());
    }
    // Sprite PNGs arrive as base64 through the same text-only Tauri command.
    if files.values().map(String::len).sum::<usize>() > MAX_BYTES.div_ceil(3) * 4 {
        return Err("资源包超过 32 MiB".into());
    }
    let mut total = 0;
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mut manifest = String::from("<?xml version=\"1.0\" encoding=\"utf-8\"?>\r\n<files>\r\n");
    // Match the file checksums and Windows path separators in ProjectTool's yymanifest.xml.
    for (path, text) in files {
        let body = if path.ends_with(".png") {
            let png = crate::library::decode(&text)?;
            if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err("无效的弹幕贴图".into());
            }
            png
        } else {
            text.into_bytes()
        };
        total += body.len();
        if total > MAX_BYTES {
            return Err("资源包超过 32 MiB".into());
        }
        let digest = md5::compute(&body);
        manifest.push_str(&format!(
            "\t<file md5=\"{digest:X}\">{}</file>\r\n",
            path.replace('/', "\\")
        ));
        zip.start_file(path, opts).map_err(|e| e.to_string())?;
        zip.write_all(&body).map_err(|e| e.to_string())?;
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
    fn archives_binary_sprite_and_layer_with_matching_checksums() {
        const FRAME: &str = "0cedfeb8-d128-44c5-83c8-389836bba816";
        const LAYER: &str = "c35c34e5-141a-4e6f-a637-6a0caf3a0429";
        let data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
        let png = crate::library::decode(data).unwrap();
        let paths = [
            format!("sprites/spr_orb/{FRAME}.png"),
            format!("sprites/spr_orb/layers/{FRAME}/{LAYER}.png"),
        ];
        let mut files = sample();
        files.insert("sprites/spr_orb/spr_orb.yy".into(), "{}".into());
        for path in &paths {
            files.insert(path.clone(), data.into());
        }
        let bytes = create("uteu_wave", files).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut manifest = String::new();
        zip.by_name("yymanifest.xml")
            .unwrap()
            .read_to_string(&mut manifest)
            .unwrap();
        assert!(zip.by_name("sprites/spr_orb/spr_orb.yy").is_ok());
        for path in paths {
            let mut actual = Vec::new();
            zip.by_name(&path)
                .unwrap()
                .read_to_end(&mut actual)
                .unwrap();
            assert_eq!(actual, png);
            assert!(manifest.contains(&format!(
                "md5=\"{:X}\">{}</file>",
                md5::compute(&png),
                path.replace('/', "\\")
            )));
        }
    }

    #[test]
    fn rejects_malformed_sprite_data() {
        for bad in ["!", "", "bm90IGEgcG5n"] {
            let mut files = sample();
            files.insert(
                "sprites/spr_x/0cedfeb8-d128-44c5-83c8-389836bba816.png".into(),
                bad.into(),
            );
            assert!(create("uteu_wave", files).is_err());
        }
    }

    #[test]
    fn archives_animation_curve_assets_with_matching_checksums() {
        let path = "animcurves/acrv_uteu_wave_0/acrv_uteu_wave_0.yy";
        let body = r#"{"resourceType":"GMAnimCurve","name":"acrv_uteu_wave_0"}"#;
        let mut files = sample();
        files.insert(path.into(), body.into());
        let bytes = create("uteu_wave", files).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut actual = String::new();
        zip.by_name(path)
            .unwrap()
            .read_to_string(&mut actual)
            .unwrap();
        assert_eq!(actual, body);
        let mut manifest = String::new();
        zip.by_name("yymanifest.xml")
            .unwrap()
            .read_to_string(&mut manifest)
            .unwrap();
        assert!(manifest.contains(&format!(
            "md5=\"{:X}\">{}</file>",
            md5::compute(body),
            path.replace('/', "\\")
        )));
    }

    #[test]
    fn reject_incomplete_or_unsafe_paths() {
        for p in [
            "../escape.gml",
            "scripts/../x.gml",
            "objects/aa/bb/cc.yy",
            "animcurves/acrv_x/acrv_y.yy",
            "animcurves/acrv_x/acrv_x.gml",
            "animcurves/../escape.yy",
            "sprites/spr_x/spr_y.yy",
            "sprites/spr_x/preview.png",
            "sprites/spr_x/0cedfeb8-d128-44c5-83c8-389836bba81z.png",
            "sprites/spr_x/layers/../0cedfeb8-d128-44c5-83c8-389836bba816.png",
            "sprites/spr_x/layers/0cedfeb8-d128-44c5-83c8-389836bba816/preview.png",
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
