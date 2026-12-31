use super::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;

const MONDAY: u64 = 1_798_387_200;

fn week() -> Action {
    Action::Week {
        monday: MONDAY,
        consent: true,
    }
}

fn configured() -> WeRead {
    let local = WeRead::default();
    local.session.lock().unwrap().key = Some("synthetic".into());
    local
}

fn run(task: impl std::future::Future<Output = ()>) {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(task)
}

fn mock(
    status: u16,
    data: &str,
    before_response: impl FnOnce() + Send + 'static,
) -> (String, thread::JoinHandle<Value>) {
    let server = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let url = format!("http://{}/api/agent/gateway", server.local_addr().unwrap());
    let data = data.to_owned();
    let handle = thread::spawn(move || {
        let (mut socket, _) = server.accept().unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut reader = BufReader::new(&socket);
        let mut lines = reader.by_ref().lines().map(|line| line.unwrap());
        assert_eq!(lines.next().unwrap(), "POST /api/agent/gateway HTTP/1.1");
        let headers: Vec<_> = lines
            .take_while(|line| !line.is_empty())
            .map(|line| line.to_lowercase())
            .collect();
        assert!(headers
            .iter()
            .any(|h| h == "authorization: bearer synthetic"));
        assert!(headers
            .iter()
            .any(|h| h == "content-type: application/json"));
        assert!(!headers
            .iter()
            .any(|h| h.starts_with("cookie:") || h.starts_with("x-persona")));
        let len = headers
            .iter()
            .find_map(|h| h.strip_prefix("content-length: "))
            .unwrap();
        let mut buf = vec![0; len.parse().unwrap()];
        reader.read_exact(&mut buf).unwrap();
        before_response();
        write!(socket, "HTTP/1.1 {status} Mock\r\nLocation: /redirect\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}", data.len()).unwrap();
        serde_json::from_slice(&buf).unwrap()
    });
    (url, handle)
}

async fn call(local: &WeRead, action: Action, data: Value, expected: Value) -> Value {
    let (url, server) = mock(200, &data.to_string(), || {});
    let result = local.execute(action, &url).await.unwrap();
    assert_eq!(server.join().unwrap(), expected);
    result
}

#[test]
fn wire_contract_and_projection() {
    run(async {
        assert_eq!(GATEWAY, "https://i.weread.qq.com/api/agent/gateway");
        let local = configured();
        let weekly = call(&local, week(), json!({
            "baseTime":MONDAY,"readTimes":{"1798387200":0,"1798560000":73,"1798560001":9876},
            "totalReadTime":8080,"wrListenTime":0,"errcode":0,"upgrade_info":{"msg":"synthetic"},
            "readLongest":[{"book":{"title":"private"}}]
        }), json!({"api_name":"/readdata/detail","skill_version":"1.0.7","mode":"weekly","baseTime":MONDAY})).await;
        assert_eq!(
            weekly,
            json!({"days":[0,null,73,null,null,null,null],"total":8080,"reading":null,"listening":0,"upgrade":true})
        );
        let shelf = call(&local, Action::Shelf {}, json!({"books":[
            {"bookId":"first","title":"甲"},{"bookId":"next","title":"乙","readUpdateTime":9,"cover":"private"},
            {"bookId":"another","title":"synthetic"},{"bookId":"abc?","title":"无效"}
        ]}), json!({"api_name":"/shelf/sync","skill_version":"1.0.7"})).await;
        assert_eq!(shelf, json!({"titles":["乙","甲"],"upgrade":false}));
        for p in [0, 1, 100, 101] {
            let result = call(
                &local,
                Action::Progress { index: 0 },
                json!({"bookId":"next","book":{"progress":p,"recordReadingTime":0}}),
                json!({"api_name":"/book/getprogress","bookId":"next","skill_version":"1.0.7"}),
            )
            .await;
            assert_eq!(
                result,
                json!({"percent":(p<=100).then_some(p),"seconds":0,"upgrade":false})
            );
        }
        let notes=call(&local,Action::Notes{index:1},json!({"reviews":[
            {"review":{"content":"只在本机","abstract":"原文","author":"private"}},
            {"review":{"content":"echo synthetic"}},{"review":{"abstract":"原文"}},
            {"review":{"content":"extra"}}
        ]}),json!({"api_name":"/review/list/mine","bookid":"first","count":3,"synckey":0,"skill_version":"1.0.7"})).await;
        assert_eq!(notes, json!({"notes":["只在本机"],"upgrade":false}));
        local.run(Action::Close {}).await.unwrap();
        assert_eq!(
            local.execute(Action::Notes { index: 1 }, "").await,
            Err("disabled")
        );
        let s = local.session.lock().unwrap();
        assert!(s.books.is_empty() && !s.active);
    });
}

#[test]
fn no_access_without_configuration_consent_and_shelf_selection() {
    run(async {
        let local = configured();
        assert_eq!(WeRead::default().execute(week(), "").await, Err("missing"));
        assert_eq!(
            local
                .execute(
                    Action::Week {
                        monday: MONDAY,
                        consent: false
                    },
                    ""
                )
                .await,
            Err("disabled")
        );
        assert_eq!(local.execute(Action::Shelf {}, "").await, Err("disabled"));
        assert_eq!(
            local
                .execute(
                    Action::Week {
                        monday: MONDAY + 10800,
                        consent: true
                    },
                    ""
                )
                .await,
            Err("disabled")
        );
        local.session.lock().unwrap().active = true;
        assert_eq!(
            local.execute(Action::Notes { index: 1 }, "").await,
            Err(INVALID)
        );
        assert!(serde_json::from_value::<Action>(
            json!({"kind":"shelf","api_name":"/file/import"})
        )
        .is_err());
        assert!(
            serde_json::from_value::<Action>(json!({"kind":"notes","index":0,"bookid":"x"}))
                .is_err()
        );
        local.run(Action::Clear {}).await.unwrap();
        assert_eq!(local.execute(week(), "").await, Err("missing"));
    });
}

#[test]
fn rejected_access_purges_credentials_and_book_selection() {
    run(async {
        for (status, body, error) in [
            (401, "expired", "denied"),
            (403, "revoked", "denied"),
            (
                200,
                r#"{"errcode":-1,"errmsg":"synthetic","readTimes":{"1798387200":100}}"#,
                "rejected",
            ),
        ] {
            let local = configured();
            {
                let mut s = local.session.lock().unwrap();
                s.active = true;
                s.books.push("test".into());
            }
            let (url, server) = mock(status, body, || {});
            assert_eq!(
                local.execute(Action::Notes { index: 0 }, &url).await,
                Err(error)
            );
            server.join().unwrap();
            assert_eq!(local.execute(week(), "").await, Err("missing"));
            let s = local.session.lock().unwrap();
            assert!(s.key.is_none() && !s.active && s.books.is_empty());
        }
    });
}

#[test]
fn retry_and_late_reply_after_clear() {
    run(async {
        let local = Arc::new(configured());
        for (status, body, error) in [
            (302, "", UNAVAILABLE),
            (429, "", "limited"),
            (500, "synthetic", UNAVAILABLE),
            (200, "not json", INVALID),
            (200, r#"{"baseTime":123}"#, INVALID),
        ] {
            let (url, server) = mock(status, body, || {});
            assert_eq!(local.execute(week(), &url).await, Err(error));
            server.join().unwrap();
        }
        let (url, server) = mock(200, r#"{"totalReadTime":0}"#, || {});
        let result = local.execute(week(), &url).await.unwrap();
        assert_eq!(
            result["days"],
            json!([null, null, null, null, null, null, null])
        );
        assert_eq!(result["total"], 0);
        server.join().unwrap();
        let copy = Arc::clone(&local);
        let (url, server) = mock(
            200,
            r#"{"books":[{"title":"private","bookId":"x"}]}"#,
            move || copy.clear(),
        );
        assert_eq!(local.execute(Action::Shelf {}, &url).await, Err("disabled"));
        server.join().unwrap();
        assert_eq!(local.execute(week(), "").await, Err("missing"));
    });
}
