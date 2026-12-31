use super::*;
use api::{endpoint, normalize_base};
use serde_json::json;
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    path::PathBuf,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

#[test]
fn only_bundled_windows_pages() {
    for good in [
        "http://tauri.localhost/",
        "http://tauri.localhost/system?tab=settings",
        "http://tauri.localhost/chat/index.html",
    ] {
        assert!(bundled_page(&Url::parse(good).unwrap()));
    }
    for bad in [
        "https://tauri.localhost/",
        "http://tauri.localhost:8080/",
        "http://tauri.localhost.evil/",
        "http://user@tauri.localhost/",
        "http://tauri.localhost/icons/x.svg",
        "https://example.org/",
        "data:text/html,test",
        "about:blank",
    ] {
        assert!(!bundled_page(&Url::parse(bad).unwrap()));
    }
}

#[test]
fn codes_match_release_job_and_are_js_safe() {
    assert_eq!(version_code("1.0.9"), Ok(10009));
    assert_eq!(version_code("3.99.99"), Ok(39999));
    assert_eq!(version_code("0.1.0"), Ok(100));
    for invalid in [
        "1.0",
        "1.0.0.1",
        "2.100.0",
        "1.0.100",
        "0.-1.2",
        "1.01.0",
        "1.2.3-beta",
        "18446744073709551615.2.3",
        "900719925475.0.0",
    ] {
        assert!(version_code(invalid).is_err());
    }
}

#[test]
fn normalized_base_cannot_change_the_gateway_or_http_scope() {
    for host in [
        "localhost",
        "127.0.0.1",
        "10.0.0.1",
        "192.168.255.2",
        "172.16.1.1",
        "172.31.1.1",
    ] {
        let url = format!("http://{host}:3001/");
        assert_eq!(normalize_base(&url).unwrap().as_str(), url);
    }
    let url = normalize_base("HTTPS://Example.ORG:443/x/persona-api").unwrap();
    assert_eq!(url.as_str(), "https://example.org/x/persona-api/");
    assert_eq!(
        endpoint(
            url.as_str(),
            "/api/mobile/v1/chat/conversations/personal%3Amain"
        )
        .unwrap()
        .as_str(),
        "https://example.org/x/persona-api/api/mobile/v1/chat/conversations/personal%3Amain"
    );
    for bad in [
        "http://172.15.0.1",
        "http://172.32.0.1",
        "http://192.169.0.1",
        "http://127.0.0.2",
        "http://127.1",
        "http://0177.0.0.1",
        "http://2130706433",
        "http://localhost.evil",
        "https://@example.org",
        "https://user:pwd@host",
        "https://host:0",
        "https://host:",
        "https://host/../prefix",
        "https://host/%2e%2e",
        "https://host/a//b",
        "https://host/a\\b",
        "https://host?q=x",
        "https://host/#",
        "https://host/\tx",
        "ftp://host",
        "//host",
        "",
    ] {
        assert!(normalize_base(bad).is_err(), "{bad}");
    }
}

#[test]
fn bridge_rejects_unsafe_routes_headers_and_bodies_before_network() {
    tauri::async_runtime::block_on(async {
        let dir = Sandbox::new();
        let bridge = dir.bridge();
        for bad in [
            "",
            "../bootstrap",
            "%2e%2e/bootstrap",
            "%252e%252e/a",
            "%2F",
            "a%5Cb",
            "a\\b",
            "a//b",
            "a/./b",
            "https://evil",
            "http:evil",
            "a%00",
            "a b",
            "a\tb",
            "a?x=2",
            "a#b",
            "a..b",
            "pair",
            "PAIR",
            "%70air",
            "token/refresh",
            "session/revoke",
            "token%2Frefresh",
            "reminders/todo%3A1%2F..%2Ftoken/action",
            "reminders/todo%3A1%252Ftoken/action",
            "reminders/todo%3A1%5Ctoken/action",
        ] {
            let path = format!("/api/mobile/v1/{bad}");
            assert!(
                api::request(&bridge, "POST", &path, None, None, None)
                    .await
                    .is_err(),
                "{bad}"
            );
        }
        for bad in [
            "/api/mobile/pairing-code",
            "/api/mobile/v11/todos",
            "/api/todos",
            "https://host/api/mobile/v1/chat",
        ] {
            assert!(api::request(&bridge, "GET", bad, None, None, None)
                .await
                .is_err());
        }
        let valid = "/api/mobile/v1/reminders/calendar%3Aa%2Fb%3A10%3A00%2B08%3A00/action";
        assert_eq!(
            api::request(
                &bridge,
                "POST",
                valid,
                None,
                None,
                Some(json!({"action":"dismiss"}))
            )
            .await
            .unwrap()
            .status,
            401
        );
        let path = "/api/mobile/v1/todos";
        for name in [
            "authorization",
            "Cookie",
            "ORIGIN",
            "Host",
            "Proxy-Authorization",
            "X-Persona-App-Version",
            "X-Forwarded-Host",
            "Connection",
            "Content-Length",
            "Idempotency-Key",
        ] {
            let headers = Headers::from([(name.into(), "application/json".into())]);
            assert!(
                api::request(&bridge, "GET", path, None, Some(headers), None)
                    .await
                    .is_err()
            );
        }
        assert!(api::request(&bridge, "TRACE", path, None, None, None)
            .await
            .is_err());
        assert!(
            api::request(&bridge, "GET", path, None, None, Some(json!({})))
                .await
                .is_err()
        );
        assert!(
            api::request(&bridge, "POST", path, None, None, Some(json!("not JSON")))
                .await
                .is_err()
        );
        assert_eq!(request(&bridge).await.unwrap()["status"], 401);
    })
}

#[test]
fn session_lock_reports_the_display_name() {
    let sandbox = Sandbox::new();
    let _first = crate::storage::Store::open(sandbox.0.clone()).unwrap();
    assert_eq!(
        crate::storage::Store::open(sandbox.0.clone()).err(),
        Some("会话目录正由另一个 Today 实例使用")
    );
}

pub struct Sandbox(pub PathBuf);
impl Sandbox {
    pub fn new() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!(
                "test-{}-{nanos}-{:?}",
                std::process::id(),
                thread::current().id()
            ));
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn bridge(&self) -> Bridge {
        Bridge::new(self.0.clone(), self.0.clone(), "1.0.9".into()).unwrap()
    }
}
impl Drop for Sandbox {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

pub fn server(responses: Vec<(u16, Vec<u8>)>) -> (String, thread::JoinHandle<Vec<String>>) {
    server_with(responses, |_| {})
}

fn server_with(
    responses: Vec<(u16, Vec<u8>)>,
    before_reply: impl Fn(usize) + Send + 'static,
) -> (String, thread::JoinHandle<Vec<String>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}/persona-api/", listener.local_addr().unwrap());
    listener.set_nonblocking(true).unwrap();
    let handle = thread::spawn(move || {
        let mut requests = Vec::new();
        for (status, data) in responses {
            let start = Instant::now();
            let mut stream = loop {
                if let Ok((stream, _)) = listener.accept() {
                    break stream;
                }
                assert!(start.elapsed() < Duration::from_secs(8), "missing request");
                thread::sleep(Duration::from_millis(2));
            };
            stream.set_nonblocking(false).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(4)))
                .unwrap();
            let mut reader = BufReader::new(&stream);
            let mut request = String::new();
            while !request.ends_with("\r\n\r\n") {
                assert_ne!(reader.read_line(&mut request).unwrap(), 0);
            }
            let size = request
                .to_lowercase()
                .lines()
                .find_map(|s| {
                    s.strip_prefix("content-length: ")
                        .and_then(|n| n.parse().ok())
                })
                .unwrap_or(0);
            let mut body = vec![0; size];
            reader.read_exact(&mut body).unwrap();
            request.push_str(&String::from_utf8(body).unwrap());
            requests.push(request);
            before_reply(requests.len());
            write!(stream, "HTTP/1.1 {status} test\r\nContent-Length: {}\r\nContent-Type: application/json\r\nETag: test\r\nSet-Cookie: secret\r\nLocation: /other\r\nConnection: close\r\n\r\n", data.len()).unwrap();
            stream.write_all(&data).unwrap();
        }
        requests
    });
    (base, handle)
}

async fn request(bridge: &Bridge) -> Result<Value> {
    let reply = api::request(bridge, "GET", "/api/mobile/v1/bootstrap", None, None, None).await?;
    Ok(serde_json::to_value(reply).unwrap())
}

#[cfg(windows)]
mod windows {
    use super::*;
    use std::sync::Arc;

    fn tokens(n: u8) -> Vec<u8> {
        json!({"deviceId":"desktop-01", "accessToken":format!("access-sensitive-{n}"),
            "refreshToken":format!("refresh-sensitive-{n}")})
        .to_string()
        .into_bytes()
    }

    async fn pair(bridge: &Bridge, base: &str) {
        let status = bridge.pair(base, "ABCDEFGHJKLM", "test").await.unwrap();
        assert_eq!(
            serde_json::to_value(status).unwrap(),
            json!({
                "paired":true, "apiBaseUrl":base, "deviceId":"desktop-01", "deviceName":"test"
            })
        );
    }

    const SYNTHETIC: &str = "synthetic-input-only";

    fn maimemo_result(result: maimemo::DesktopMaimemoQuickRefreshResult) -> Value {
        let value = serde_json::to_value(result).unwrap();
        let encoded = value.to_string();
        for forbidden in [SYNTHETIC, "sensitive", "untrusted", "apiKey", "http:"] {
            assert!(
                !encoded.contains(forbidden),
                "IPC result contained private data"
            );
        }
        assert!(value["expiresAt"].is_null());
        value
    }

    #[test]
    fn maimemo_confirmed_static_key_uses_the_paired_bridge_in_order() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let (base, srv) = server(vec![
                (201, tokens(1)),
                (
                    200,
                    json!({"configured":true,"authMode":"static_key","apiKey":SYNTHETIC,
                    "accessTokenExpiresAt":"untrusted"})
                    .to_string()
                    .into_bytes(),
                ),
                (
                    200,
                    br#"{"ok":true,"status":"ok","errorMessage":"untrusted"}"#.to_vec(),
                ),
                (
                    200,
                    br#"{"todayPlan":{"dataStatus":"ok","degraded":false}}"#.to_vec(),
                ),
            ]);
            pair(&bridge, &base).await;
            let before = fs::read(dir.0.join("session.json")).unwrap();
            // Only the prompt is simulated. The production prompt rejects loopback HTTP.
            let result = maimemo::run(&bridge, move |destination| {
                assert!(base == destination);
                Ok(Some(SYNTHETIC.into()))
            })
            .await;
            let value = maimemo_result(result);
            assert!(value["ok"] == true && value["testOk"] == true && value["status"] == "ok");
            assert!(value["cancelled"] == false);
            assert!(fs::read(dir.0.join("session.json")).unwrap() == before);
            let sent = srv.join().unwrap();
            let routes = [
                "PUT /persona-api/api/mobile/v1/integrations/maimemo/config ",
                "POST /persona-api/api/mobile/v1/integrations/maimemo/test ",
                "GET /persona-api/api/mobile/v1/study/vocab-plan?refresh=1 ",
            ];
            for (i, route) in routes.iter().enumerate() {
                let (headers, body) = sent[i + 1].split_once("\r\n\r\n").unwrap();
                assert!(headers.starts_with(route) && !headers.contains(SYNTHETIC));
                let headers = headers.to_ascii_lowercase();
                assert!(headers.contains("authorization: bearer access-sensitive-1"));
                assert!(headers.contains("x-persona-app-version: 1.0.9"));
                match i {
                    0 => assert!(serde_json::from_str::<Value>(body)
                        .is_ok_and(|v| v == json!({"apiKey":SYNTHETIC}))),
                    1 => assert!(body == "{}"),
                    _ => assert!(body.is_empty()),
                }
            }
        })
    }

    #[test]
    fn maimemo_cancellation_invalid_input_and_insecure_destinations_never_write() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let result = maimemo::run(&bridge, |_| panic!("unexpected prompt")).await;
            assert!(maimemo_result(result)["status"] == "unpaired");
            let (base, srv) = server(vec![(201, tokens(1)), (200, b"{}".to_vec())]);
            pair(&bridge, &base).await;
            let result = maimemo::quick_refresh(&bridge).await;
            assert!(maimemo_result(result)["status"] == "unavailable");
            let cancelled = maimemo_result(maimemo::run(&bridge, |_| Ok(None)).await);
            assert!(cancelled["cancelled"] == true && cancelled["ok"] == false);
            for bad in [
                "",
                " ",
                "Bearer",
                "Bearer text",
                "***",
                "a\nb",
                "非ASCII",
                &"x".repeat(4097),
            ] {
                let input = bad.to_owned();
                let result = maimemo::run(&bridge, move |_| Ok(Some(input))).await;
                assert!(maimemo_result(result)["status"] == "invalid_input");
            }
            // The very next request observed after pairing must be this read.
            assert!(request(&bridge).await.is_ok());
            assert!(srv.join().unwrap()[1].starts_with("GET /persona-api/api/mobile/v1/bootstrap "));
        })
    }

    #[test]
    fn maimemo_requires_confirmed_save_and_reports_partial_success_without_echoes() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let saved = br#"{"configured":true,"authMode":"static_key"}"#.to_vec();
            let error = json!({"message":SYNTHETIC,"status":"untrusted","ok":false,
                "errorMessage":"access-sensitive-1"})
            .to_string()
            .into_bytes();
            let (base, srv) = server(vec![
                (201, tokens(1)),
                (400, error.clone()),
                (
                    200,
                    br#"{"configured":true,"authMode":"oidc_refresh"}"#.to_vec(),
                ),
                (
                    200,
                    br#"{"configured":false,"authMode":"static_key"}"#.to_vec(),
                ),
                (200, b"untrusted".to_vec()),
                (200, saved.clone()),
                (200, error.clone()),
                (503, error.clone()),
                (200, saved.clone()),
                (429, error.clone()),
                (
                    200,
                    br#"{"todayPlan":{"dataStatus":"ok","degraded":false}}"#.to_vec(),
                ),
                (200, saved),
                (200, br#"{"ok":true,"status":"ok"}"#.to_vec()),
                (
                    200,
                    br#"{"todayPlan":{"dataStatus":"ok","degraded":true}}"#.to_vec(),
                ),
            ]);
            pair(&bridge, &base).await;
            let submit = || maimemo::run(&bridge, |_| Ok(Some(SYNTHETIC.into())));
            for _ in 0..4 {
                let result = maimemo_result(submit().await);
                assert!(result["status"] == "save_failed" && result["ok"] == false);
            }
            for plan in ["未能完整刷新", "已刷新"] {
                let result = maimemo_result(submit().await);
                assert!(result["ok"] == true && result["testOk"] == false);
                assert!(result["status"] == "saved_test_failed");
                assert!(result["message"].as_str().unwrap().contains(plan));
            }
            let result = maimemo_result(submit().await);
            assert!(result["ok"] == true && result["testOk"] == true);
            assert!(result["status"] == "refresh_failed");
            let sent = srv.join().unwrap();
            assert!(sent[1..=5].iter().all(|req| req.starts_with("PUT ")));
        })
    }

    #[test]
    fn maimemo_single_flight_rejects_confirmation_after_pair_or_unpair() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = Arc::new(dir.bridge());
            let (base, srv) = server(vec![
                (201, tokens(1)),
                (201, tokens(2)),
                (200, vec![]),
                (200, vec![]),
            ]);
            pair(&bridge, &base).await;
            for unpair in [false, true] {
                let (ready, wait_ready) = tokio::sync::oneshot::channel();
                let (resume, wait_resume) = std::sync::mpsc::channel();
                let copy = Arc::clone(&bridge);
                let job = tokio::spawn(async move {
                    maimemo::run(&copy, move |_| {
                        ready.send(()).unwrap();
                        wait_resume.recv_timeout(Duration::from_secs(5)).unwrap();
                        Ok(Some(SYNTHETIC.into()))
                    })
                    .await
                });
                tokio::time::timeout(Duration::from_secs(5), wait_ready)
                    .await
                    .unwrap()
                    .unwrap();
                let busy = maimemo::run(&bridge, |_| panic!("duplicate prompt")).await;
                assert!(maimemo_result(busy)["status"] == "busy");
                if unpair {
                    bridge.unpair().await.unwrap();
                } else {
                    pair(&bridge, &base).await;
                }
                resume.send(()).unwrap();
                assert!(maimemo_result(job.await.unwrap())["status"] == "session_changed");
                if !unpair {
                    request(&bridge).await.unwrap();
                }
            }
            let sent = srv.join().unwrap();
            assert!(sent
                .iter()
                .all(|r| !r.contains("maimemo") && !r.contains(SYNTHETIC)));
        })
    }

    #[test]
    fn reminders_use_mobile_auth_and_ignore_legacy_404() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let (base, srv) = server(vec![
                (201, tokens(1)),
                (404, vec![]),
                (200, br#"{"due":[],"muted":false,"unreadCount":0}"#.to_vec()),
            ]);
            pair(&bridge, &base).await;
            assert!(reminders::fetch(&bridge).await.unwrap().is_none());
            assert_eq!(
                reminders::fetch(&bridge)
                    .await
                    .unwrap()
                    .unwrap()
                    .unread_count,
                0
            );
            let requests = srv.join().unwrap();
            assert!(
                requests[1].starts_with("GET /persona-api/api/mobile/v1/reminders?windowHours=24 ")
            );
            assert!(requests[1]
                .to_ascii_lowercase()
                .contains("authorization: bearer access-sensitive-1"));
        });
    }

    #[test]
    fn dpapi_restart_concurrent_refresh_and_revoke_failure() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let session = dir.0.join("session.json");
            let (base, server) = server(vec![
                (201, tokens(1)),
                (200, tokens(2)),
                (200, b"{}".to_vec()),
                (200, b"{}".to_vec()),
                (503, vec![]),
            ]);
            pair(&dir.bridge(), &base).await;
            let stored = fs::read_to_string(&session).unwrap();
            assert!(
                !stored.contains("sensitive")
                    && !stored.contains("desktop-01")
                    && !stored.contains(&base)
            );
            assert!(serde_json::from_str::<Value>(&stored).unwrap()["dpapi"].is_array());
            // Restart after an in-place upgrade with the original DPAPI session.
            let bridge =
                Arc::new(Bridge::new(dir.0.clone(), dir.0.clone(), "1.1.0".into()).unwrap());
            let mut jobs = Vec::new();
            for _ in 0..2 {
                let shared = Arc::clone(&bridge);
                jobs.push(tokio::spawn(async move { request(&shared).await.unwrap() }));
            }
            for job in jobs {
                let reply = job.await.unwrap();
                assert_eq!(reply["status"], 200);
                assert_eq!(
                    reply["headers"],
                    json!({"content-type":"application/json","etag":"test","content-length":"2"})
                );
            }
            assert_ne!(fs::read_to_string(&session).unwrap(), stored);
            let generation = bridge.generation();
            bridge.unpair().await.unwrap();
            assert!(!session.exists());
            assert_eq!(request(&bridge).await.unwrap()["status"], 401);
            assert!(bridge.ensure_current(generation).is_err());
            let sent = server.join().unwrap();
            for (index, request) in sent.iter().enumerate() {
                let version = if index == 0 { "1.0.9" } else { "1.1.0" };
                let headers = request.to_ascii_lowercase();
                let mut values = headers
                    .lines()
                    .filter_map(|line| line.strip_prefix("x-persona-app-version: "));
                assert_eq!(values.next(), Some(version));
                assert_eq!(values.next(), None);
            }
            let refresh = sent[1].split_once("\r\n\r\n").unwrap().1;
            assert_eq!(
                serde_json::from_str::<Value>(refresh).unwrap()["appVersion"],
                "1.1.0"
            );
            assert!(sent[0].starts_with("POST /persona-api/api/mobile/v1/pair "));
            assert_eq!(
                serde_json::from_str::<Value>(sent[0].split_once("\r\n\r\n").unwrap().1).unwrap(),
                json!({"name":"test","code":"ABCDEFGHJKLM","appVersion":"1.0.9","platform":"windows"})
            );
            assert!(sent[1].contains("/token/refresh ") && sent[1].contains("refresh-sensitive-1"));
            assert!(sent[2..]
                .iter()
                .all(|r| r.contains("Bearer access-sensitive-2")));
            assert!(sent[4].contains("/session/revoke "));
            drop(bridge);
            fs::write(session, br#"{"dpapi":[1,2,3]}"#).unwrap();
            assert_eq!(request(&dir.bridge()).await.unwrap()["status"], 401);
        })
    }

    #[test]
    fn auth_retry_is_bounded_temporary_failure_preserves_record_and_denial_removes_it() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let (base, server) = server(vec![
                (201, tokens(1)),
                (401, vec![]),
                (200, tokens(2)),
                (401, vec![]),
                (401, vec![]),
                (503, vec![]),
                (401, vec![]),
                (403, vec![]),
            ]);
            pair(&bridge, &base).await;
            assert_eq!(request(&bridge).await.unwrap()["status"], 401);
            assert!(request(&bridge).await.is_err());
            assert!(dir.0.join("session.json").exists());
            assert_eq!(
                request(&bridge).await.unwrap()["bodyText"],
                r#"{"error":"pairing_required"}"#
            );
            assert!(!dir.0.join("session.json").exists());
            let requests = server.join().unwrap();
            assert!(requests[3].contains("Bearer access-sensitive-2"));
            assert!(
                requests[5].contains("refresh-sensitive-2")
                    && requests[7].contains("refresh-sensitive-2")
            );
        })
    }

    #[test]
    fn late_unauthorized_request_cannot_refresh_a_replacement_session() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = Arc::new(dir.bridge());
            let (ready, wait_ready) = std::sync::mpsc::channel();
            let (resume, wait_resume) = std::sync::mpsc::channel();
            let (old, first) = server_with(vec![(201, tokens(1)), (401, vec![])], move |n| {
                if n == 2 {
                    ready.send(()).unwrap();
                    wait_resume.recv_timeout(Duration::from_secs(5)).unwrap();
                }
            });
            let (new, second) = server(vec![(201, tokens(2)), (200, b"{}".to_vec())]);
            pair(&bridge, &old).await;
            let copy = Arc::clone(&bridge);
            let job = tokio::spawn(async move { request(&copy).await });
            wait_ready.recv_timeout(Duration::from_secs(5)).unwrap();
            pair(&bridge, &new).await;
            resume.send(()).unwrap();
            assert_eq!(job.await.unwrap(), Err(session::CHANGED));
            assert_eq!(request(&bridge).await.unwrap()["status"], 200);
            assert!(first.join().unwrap()[1].contains("Bearer access-sensitive-1"));
            let requests = second.join().unwrap();
            assert!(!requests[0].contains("sensitive"));
            assert!(requests[1].contains("Bearer access-sensitive-2"));
        })
    }

    #[test]
    fn failed_atomic_write_preserves_old_pairing_but_drops_rotated_credentials() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let (base, server) = server(vec![
                (201, tokens(1)),
                (201, tokens(2)),
                (401, vec![]),
                (200, tokens(3)),
            ]);
            pair(&bridge, &base).await;
            let file = dir.0.join("session.json");
            let before = fs::read(&file).unwrap();
            fs::create_dir(dir.0.join("session.json.tmp")).unwrap();
            assert!(bridge.pair(&base, "ABCDEFGHJKLM", "other").await.is_err());
            assert_eq!(fs::read(&file).unwrap(), before);
            assert!(request(&bridge).await.is_err());
            assert!(!file.exists());
            assert_eq!(request(&bridge).await.unwrap()["status"], 401);
            let sent = server.join().unwrap();
            assert!(sent[2].contains("Bearer access-sensitive-1"));
            assert!(sent[3].contains("refresh-sensitive-1"));
        });
    }

    #[test]
    fn body_query_redirects_echo_and_untrusted_update() {
        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge = dir.bridge();
            let (base, server) = server(vec![
                (201, tokens(1)),
                (307, vec![]),
                (200, br#"{"msg":"access-sensitive-\u0031"}"#.to_vec()),
                (200, tokens(3)),
                (200, br#"{"available":false,"platform":"windows"}"#.to_vec()),
            ]);
            pair(&bridge, &base).await;
            let query = Query::from([("q".into(), json!("a +&/中")), ("limit".into(), json!(5))]);
            let headers = Headers::from([
                ("Idempotency-Key".into(), "Chat:A-1".into()),
                (
                    "Content-Type".into(),
                    "application/json; charset=UTF-8".into(),
                ),
            ]);
            let response = api::request(
                &bridge,
                "PATCH",
                "/api/mobile/v1/chat/conversations/personal%3Amain",
                Some(query),
                Some(headers),
                Some(json!(r#"{"title":"测试"}"#)),
            )
            .await
            .unwrap();
            assert_eq!(serde_json::to_value(response).unwrap()["status"], 307);
            assert!(request(&bridge).await.is_err());
            assert!(request(&bridge).await.is_err());
            let check = serde_json::to_value(update::check(&bridge, 100).await.unwrap()).unwrap();
            assert_eq!(check["available"], false);
            assert!(check["message"].is_string());
            let sent = server.join().unwrap();
            assert!(sent[1].starts_with("PATCH /persona-api/api/mobile/v1/chat/conversations/personal%3Amain?limit=5&q=a+%2B%26%2F%E4%B8%AD "));
            assert!(sent[1].ends_with(r#"{"title":"测试"}"#));
            assert!(sent[1].contains("idempotency-key: Chat:A-1\r\n"));
            assert!(sent[4]
                .starts_with("GET /persona-api/api/mobile/v1/releases/latest?platform=windows "));
        })
    }
}

#[test]
fn hotkey_validation_fallback_and_patch() {
    use prefs::*;
    assert_eq!(parse("shift+Ctrl+t"), Ok((6, 84)));
    for bad in [
        "Space",
        "Alt+F4",
        "Ctrl+Alt+Delete",
        "Win+L",
        "Alt+Alt+T",
        "Ctrl+F12",
        "Ctrl++K",
    ] {
        assert!(parse(bad).is_err());
    }
    let p = Preferences::default();
    let custom = p.patch(json!({"summonHotkey":"Ctrl+Shift+K"})).unwrap();
    assert!(custom.summon_hotkey_customized);
    assert!(p
        .patch(json!({"globalSummonHotkey":null}))
        .unwrap()
        .summon_hotkey
        .is_none());
    assert_eq!(
        p.patch(json!({"globalQuickCaptureHotkey":"Ctrl+K"}))
            .unwrap()
            .quick_capture_hotkey
            .as_deref(),
        Some("Ctrl+K")
    );
    assert!(custom
        .patch(json!({"quickCaptureHotkey":"shift+ctrl+k"}))
        .is_err());
    assert!(p
        .patch(json!({"summonHotkey":null}))
        .unwrap()
        .summon_hotkey
        .is_none());
    assert_eq!(
        custom
            .patch(json!({"summonHotkeyCustomized":false}))
            .unwrap()
            .summon_hotkey,
        p.summon_hotkey
    );
    let mut attempts = Vec::new();
    let status = select(Some(DEFAULT), true, |key| {
        attempts.push(key);
        if key == (5, 32) {
            Ok(())
        } else {
            Err(CONFLICT)
        }
    });
    assert_eq!(attempts, [(1, 32), (6, 84), (5, 32)]);
    assert_eq!(status.status, "fallback");
    assert_eq!(status.active.as_deref(), Some("Alt+Shift+Space"));
    assert_eq!(
        select(Some(DEFAULT), false, |_| Err(CONFLICT)).status,
        "conflict"
    );
    assert_eq!(select(None, false, |_| panic!()).status, "disabled");
    let dir = Sandbox::new();
    let path = dir.0.join("desktop-prefs.json");
    save(&path, &p).unwrap();
    save(&path, &custom).unwrap();
    assert_eq!(Preferences::load(&path).summon_hotkey, custom.summon_hotkey);
}

#[test]
fn delivery_is_bounded_scoped_and_mutable() {
    use reminders::*;
    let mut seen = Delivered::default();
    for i in 0..513 {
        let key = digest("a", &format!("todo:1@{i}"));
        seen.record(key.clone());
        seen.record(key);
    }
    assert!(!seen.contains(&digest("a", "todo:1@0")));
    assert!(seen.contains(&digest("a", "todo:1@1")));
    assert!(!seen.contains(&digest("b", "todo:1@1")));
    let projection = |muted| {
        serde_json::from_value::<Projection>(json!({
            "unreadCount":3,"muted":muted,"due":[
              {"deliveryKey":"key@1","targetRoute":"/study","title":"A"},
              {"deliveryKey":"key@4","targetRoute":"/","title":"Video"},
              {"deliveryKey":"key@2","targetRoute":"//evil.test","title":"B"},
              {"deliveryKey":"key@3","targetRoute":"/calendar","muted":true,"title":"C"}
            ]
        }))
        .unwrap()
    };
    assert_eq!(projection(false).active().len(), 2);
    assert!(projection(true).active().is_empty());
}

#[test]
fn cleanup_only_known_installer_files() {
    let dir = Sandbox::new();
    for name in ["today.exe", "today.exe.part", "other.part", "readme.txt"] {
        fs::write(dir.0.join(name), []).unwrap();
    }
    fs::create_dir(dir.0.join("folder.exe")).unwrap();
    update::cleanup(&dir.0);
    assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 3);
}
