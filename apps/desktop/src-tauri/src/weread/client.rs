//! Local desktop only. Never reuse the paired Persona client or pass through gateway JSON.
use reqwest::{Client, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::Duration;

#[cfg(test)]
#[path = "tests.rs"]
mod tests;

const GATEWAY: &str = "https://i.weread.qq.com/api/agent/gateway";
const DAY: u64 = 86_400;
const UNAVAILABLE: &str = "unavailable";
const INVALID: &str = "invalid";
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Week { monday: u64, consent: bool },
    Shelf {},
    Progress { index: usize },
    Notes { index: usize },
    Close {},
    Clear {},
}

#[derive(Default)]
struct Session {
    key: Option<String>,
    active: bool,
    books: Vec<String>,
    revision: u64,
}

impl Session {
    fn close(&mut self, clear: bool) {
        self.revision += 1;
        self.active = false;
        self.books.clear();
        if clear {
            self.key = None;
        }
    }

    fn request(&self, action: &Action) -> Result<Value> {
        let book = |index: usize| self.books.get(index).ok_or(INVALID);
        let mut body = match *action {
            // Epoch day 4 was a Monday. Require a Shanghai midnight, never a study-day boundary.
            Action::Week {
                monday,
                consent: true,
            } if monday < 4_102_444_800 && (monday + 28_800) % (7 * DAY) == 4 * DAY => {
                json!({"api_name":"/readdata/detail","mode":"weekly","baseTime":monday})
            }
            _ if !self.active => return Err("disabled"),
            Action::Shelf {} => json!({"api_name":"/shelf/sync"}),
            Action::Progress { index } => {
                json!({"api_name":"/book/getprogress","bookId":book(index)?})
            }
            Action::Notes { index } => {
                json!({"api_name":"/review/list/mine","bookid":book(index)?,"count":3,"synckey":0})
            }
            _ => return Err(INVALID),
        };
        body["skill_version"] = json!("1.0.7");
        Ok(body)
    }

    fn project(&mut self, action: Action, data: Value) -> Result<Value> {
        let key = self.key.as_deref().ok_or("disabled")?;
        let safe = |s: &&str| !s.trim().is_empty() && !s.contains(key) && !s.contains("wrk-");
        let mut output = match action {
            Action::Week { monday, .. } => {
                if !data["baseTime"].is_null() && data["baseTime"].as_u64() != Some(monday) {
                    return Err(INVALID);
                }
                if !data["readTimes"].is_null() && !data["readTimes"].is_object() {
                    return Err(INVALID);
                }
                let days: Vec<_> = (0..7)
                    .map(|n| seconds(&data["readTimes"][(monday + n * DAY).to_string()]))
                    .collect();
                self.active = true;
                json!({"days": days, "total": seconds(&data["totalReadTime"]),
                    "reading": seconds(&data["wrReadTime"]), "listening": seconds(&data["wrListenTime"])})
            }
            Action::Shelf {} => {
                let mut books: Vec<_> = data["books"]
                    .as_array()
                    .ok_or(INVALID)?
                    .iter()
                    .filter_map(|item| {
                        let id = item["bookId"].as_str().filter(safe)?;
                        let title = item["title"].as_str().filter(safe)?;
                        if id.len() > 128
                            || !id
                                .bytes()
                                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
                        {
                            return None;
                        }
                        Some((item["readUpdateTime"].as_u64().unwrap_or(0), id, title))
                    })
                    .collect();
                books.sort_by_key(|b| std::cmp::Reverse(b.0));
                books.truncate(30);
                self.books = books.iter().map(|b| b.1.to_owned()).collect();
                let titles: Vec<String> = books
                    .iter()
                    .map(|b| b.2.chars().take(100).collect())
                    .collect();
                json!({"titles": titles})
            }
            Action::Progress { index } => {
                if !data["bookId"].is_null() && data["bookId"].as_str() != Some(&self.books[index])
                {
                    return Err(INVALID);
                }
                let book = &data["book"];
                json!({"percent": book["progress"].as_u64().filter(|n| *n <= 100),
                    "seconds": seconds(&book["recordReadingTime"])})
            }
            Action::Notes { .. } => {
                // Never return abstract, author, links, annotations or the rest of the response.
                let notes: Vec<String> = data["reviews"]
                    .as_array()
                    .ok_or(INVALID)?
                    .iter()
                    .take(3)
                    .filter_map(|row| row["review"]["content"].as_str().filter(safe))
                    .map(|s| s.trim().chars().take(280).collect())
                    .collect();
                json!({"notes": notes})
            }
            _ => return Err(INVALID),
        };
        output["upgrade"] = json!(!data["upgrade_info"].is_null());
        Ok(output)
    }
}

fn seconds(value: &Value) -> Option<u64> {
    value.as_u64().filter(|s| *s <= 9_007_199_254_740_991)
}

#[derive(Default)]
pub struct WeRead {
    session: Mutex<Session>,
    flight: tokio::sync::Mutex<()>,
}

impl WeRead {
    /// Call on the main thread before WebView or any child processes start.
    pub fn from_process() -> Self {
        const NAME: &str = "WEREAD_API_KEY";
        let key = std::env::var(NAME).ok().filter(|s| {
            s.starts_with("wrk-")
                && (5..=4096).contains(&s.len())
                && s.bytes().all(|b| b.is_ascii_graphic() && b != b'*')
        });
        std::env::remove_var(NAME);
        Self {
            session: Mutex::new(Session {
                key,
                ..Session::default()
            }),
            ..Self::default()
        }
    }

    pub fn clear(&self) {
        if let Ok(mut session) = self.session.lock() {
            session.close(true);
        }
    }

    pub async fn run(&self, action: Action) -> Result<Value> {
        self.execute(action, GATEWAY).await
    }

    // Only the in-module loopback contract tests can substitute an endpoint.
    async fn execute(&self, action: Action, endpoint: &str) -> Result<Value> {
        let lock = || self.session.lock().map_err(|_| UNAVAILABLE);
        if matches!(action, Action::Clear {} | Action::Close {}) {
            lock()?.close(matches!(action, Action::Clear {}));
            return Ok(Value::Null);
        }
        let _flight = self.flight.try_lock().map_err(|_| "busy")?;
        let (revision, request) = {
            let session = lock()?;
            let key = session.key.as_deref().ok_or("missing")?;
            let body = session.request(&action)?;
            let client = Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .retry(reqwest::retry::never())
                .timeout(Duration::from_secs(12))
                .build()
                .map_err(|_| UNAVAILABLE)?;
            (
                session.revision,
                client.post(endpoint).bearer_auth(key).json(&body),
            )
        };
        let result = send(request).await;
        let mut session = lock()?;
        // Fail closed on *any* business error. The Skill does not publish distinct revocation codes.
        if matches!(result, Err("denied" | "rejected")) {
            session.close(true);
        }
        let data = result?;
        if session.revision != revision {
            return Err("disabled");
        }
        session.project(action, data)
    }
}

async fn send(request: reqwest::RequestBuilder) -> Result<Value> {
    let mut response = request.send().await.map_err(|_| UNAVAILABLE)?;
    match response.status() {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => return Err("denied"),
        StatusCode::TOO_MANY_REQUESTS => return Err("limited"),
        StatusCode::OK => (),
        status if status.is_client_error() => return Err("rejected"),
        _ => return Err(UNAVAILABLE),
    }
    let bytes = crate::api::read_limited(&mut response, 8 * 1024 * 1024)
        .await
        .map_err(|_| UNAVAILABLE)?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if !data.is_object() {
        return Err(INVALID);
    }
    if let Some(code) = data.get("errcode") {
        if code != 0 && code != "0" {
            return Err("rejected");
        }
    }
    Ok(data)
}
