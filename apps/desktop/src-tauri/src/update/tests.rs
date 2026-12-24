use super::*;
use crate::tests::{server, Sandbox};
use serde_json::json;

fn manifest(data: &[u8]) -> Value {
    json!({
        "available":true, "version":"1.0.9", "versionCode":10009, "appName":"today",
        "platform":"windows", "fileName":"today-windows-v1.0.9-setup.exe",
        "sha256":format!("{:x}", Sha256::digest(data)), "sizeBytes":data.len(),
        "publishedAt":"2026-12-19T00:00:00Z", "changelog":"修复", "downloadPath":"https://invalid.example/file"
    })
}

#[test]
fn only_newer_windows_releases_and_windows_safe_names() {
    let value = manifest(b"abc");
    let release = parse_release(value.clone(), 10008).unwrap().unwrap();
    assert_eq!(
        release.sha256,
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert!(serde_json::to_value(&release)
        .unwrap()
        .get("downloadPath")
        .is_none());
    assert!(parse_release(value.clone(), 10009).unwrap().is_none());
    assert!(parse_release(value.clone(), 10010).unwrap().is_none());
    for (key, bad) in [
        ("sha256", json!("a".repeat(63))),
        ("sha256", json!("A".repeat(64))),
        ("sha256", json!("z".repeat(64))),
        ("platform", json!("android")),
        ("versionCode", json!(10010)),
        ("appName", json!("other")),
        ("appName", json!("Today")),
        ("sizeBytes", json!(0)),
        ("sizeBytes", json!(MAX_SIZE + 1)),
        ("fileName", json!("setup.msi")),
    ] {
        let mut other = value.clone();
        other[key] = bad;
        assert!(parse_release(other, 100).is_err());
    }
    for name in [
        "..exe",
        "setup..exe",
        "setup.msi",
        "/x.exe",
        "x\\a.exe",
        "../file.exe",
        "C:abc.exe",
        "con.exe",
        "PrN.exe",
        "NUL.x.exe",
        "LPT1.exe",
        "COM9.exe",
        "AUX.exe",
        "a.exe ",
        "a:b.exe",
        ".exe",
        "a .exe",
        "a.exe:stream",
        "bad\n.exe",
        "a%2F.exe",
    ] {
        assert!(!safe_name(name), "{name}");
    }
    assert!(safe_name("today_windows-1.0.9.exe"));
}

#[test]
fn isolated_stream_must_verify_before_mock_launch_and_clean_up_errors() {
    tauri::async_runtime::block_on(async {
        // Synthetic bytes, not an executable. No test invokes Command.
        let mut data = vec![0; 131_072];
        data[..2].copy_from_slice(b"MZ");
        data[516..532].copy_from_slice(b"\xef\xbe\xad\xdeNullsoftInst");
        for case in ["hash", "length", "format", "session", "spawn", "ok"] {
            let dir = Sandbox::new();
            let mut bytes = data.clone();
            if case == "format" {
                bytes[516] = 0;
            }
            let mut release = parse_release(manifest(&bytes), 100).unwrap().unwrap();
            if case == "hash" {
                bytes[4000] = 1;
            }
            if case == "length" {
                release.size_bytes -= 1;
            }
            let (base, server) = server(vec![(200, bytes)]);
            let client = reqwest::Client::builder().no_proxy().build().unwrap();
            let response = client
                .get(endpoint(&base, "/api/mobile/v1/releases/windows/download").unwrap())
                .bearer_auth("fixture")
                .send()
                .await
                .unwrap();
            let mut phases = Vec::new();
            let mut launched = false;
            let result = download(response, &dir.0, &release, |count, phase| {
                phases.push((count, phase));
                if case == "session" && count > 0 {
                    return Err(CHANGED);
                }
                Ok(())
            })
            .await
            .and_then(|part| {
                launch(part, &release, |path| {
                    launched = true;
                    assert_eq!(path.file_name().unwrap(), release.file_name.as_str());
                    assert_eq!(fs::read(path).unwrap(), data);
                    if case == "spawn" {
                        Err(CANCELLED)
                    } else {
                        Ok(())
                    }
                })
            });
            assert_eq!(launched, matches!(case, "spawn" | "ok"));
            assert_eq!(result.is_ok(), case == "ok");
            assert!(!dir.0.join(format!("{}.part", release.file_name)).exists());
            assert_eq!(dir.0.join(&release.file_name).exists(), case == "ok");
            if case == "ok" {
                assert_eq!(phases.first(), Some(&(0, "downloading")));
                assert_eq!(phases.last(), Some(&(release.size_bytes, "verifying")));
            }
            let sent = server.join().unwrap();
            assert!(
                sent[0].starts_with("GET /persona-api/api/mobile/v1/releases/windows/download ")
            );
            assert!(sent[0].contains("Bearer fixture"));
        }
    });
}
