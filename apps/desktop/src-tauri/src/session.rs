use crate::{
    api::{endpoint, normalize_base, read_limited},
    storage::{Saved, Store},
    update::Release,
    Result,
};
use reqwest::header::{HeaderMap, HeaderValue};
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    path::PathBuf,
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    time::Duration,
};
use tokio::sync::Mutex;

pub const UNPAIRED: &str = "401 请重新配对";
pub const CHANGED: &str = "设备会话已变更，请重新操作";
pub const NETWORK: &str = "网络请求失败，请检查设备地址和网络后重试";
const INVALID: &str = "服务端返回了无效的设备会话";

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    paired: bool,
    api_base_url: Option<String>,
    device_id: Option<String>,
    device_name: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tokens {
    device_id: String,
    access_token: String,
    refresh_token: String,
}

impl Tokens {
    async fn read(mut response: Response) -> Result<Self> {
        let bytes = read_limited(&mut response, 32 * 1024).await?;
        let tokens: Self = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
        let token_valid = |s: &str| {
            (16..=1024).contains(&s.len())
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        };
        if !token_valid(&tokens.access_token)
            || !token_valid(&tokens.refresh_token)
            || tokens.device_id.is_empty()
            || tokens.device_id.len() > 128
            || !tokens
                .device_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            || tokens.device_id.contains(&tokens.access_token)
            || tokens.device_id.contains(&tokens.refresh_token)
        {
            return Err(INVALID);
        }
        Ok(tokens)
    }
}

pub struct Session {
    saved: Saved,
    access: Option<String>,
    pub offer: Option<Release>,
}

impl Session {
    pub fn base(&self) -> &str {
        &self.saved.base
    }

    pub fn identity(&self) -> (&str, &str) {
        (&self.saved.base, &self.saved.device_id)
    }

    fn status(&self) -> Status {
        Status {
            paired: true,
            api_base_url: Some(self.saved.base.clone()),
            device_id: Some(self.saved.device_id.clone()),
            device_name: Some(self.saved.device_name.clone()),
        }
    }

    async fn rotate(&mut self, client: &Client, version: &str) -> Result<()> {
        let response = client
            .post(endpoint(self.base(), "/api/mobile/v1/token/refresh")?)
            .json(&json!({"refreshToken": self.saved.refresh_token, "appVersion": version}))
            .timeout(Duration::from_secs(12))
            .send()
            .await
            .map_err(|_| NETWORK)?;
        match response.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => return Err(UNPAIRED),
            StatusCode::OK => (),
            _ => return Err("刷新会话暂时失败，请稍后重试"),
        }
        let tokens = Tokens::read(response).await?;
        if tokens.device_id != self.saved.device_id {
            return Err(INVALID);
        }
        self.access = Some(tokens.access_token);
        self.saved.refresh_token = tokens.refresh_token;
        Ok(())
    }

    // Local state is already detached. A rotated token here must never be persisted.
    async fn revoke(mut self, client: &Client, version: &str) -> Result<()> {
        if self.access.is_none() {
            self.rotate(client, version).await?;
        }
        for attempt in 0..2 {
            let response = client
                .post(endpoint(self.base(), "/api/mobile/v1/session/revoke")?)
                .bearer_auth(self.access.as_deref().ok_or(UNPAIRED)?)
                .send()
                .await
                .map_err(|_| NETWORK)?;
            if attempt != 0 || response.status() != StatusCode::UNAUTHORIZED {
                break;
            }
            self.rotate(client, version).await?;
        }
        Ok(())
    }
}

pub struct Authorized {
    pub response: Response,
    access: String,
    refresh: String,
}

impl Authorized {
    pub fn echoed(&self, text: &str) -> bool {
        text.contains(&self.access) || text.contains(&self.refresh)
    }
}

pub struct Bridge {
    client: Client,
    version: String,
    store: Store,
    session: Mutex<Option<Session>>,
    paired: AtomicBool,
    generation: AtomicU64,
    pub reminders_changed: tokio::sync::Notify,
    pub weread: crate::weread::WeRead,
    pub updates: PathBuf,
    pub updating: Mutex<()>,
    pub maimemo_refresh: Mutex<()>,
}

impl Bridge {
    pub fn new(local: PathBuf, cache: PathBuf, version: String) -> Result<Self> {
        // All mobile endpoints share this client. The WebView cannot supply this header.
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-persona-app-version",
            HeaderValue::from_str(&version).map_err(|_| "客户端版本无效")?,
        );
        let client = Client::builder()
            .default_headers(headers)
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(45))
            .timeout(Duration::from_secs(120))
            .build()
            .map_err(|_| NETWORK)?;
        let store = Store::open(local)?;
        let session = store.load().map(|saved| Session {
            saved,
            access: None,
            offer: None,
        });
        Ok(Self {
            client,
            version,
            store,
            paired: AtomicBool::new(session.is_some()),
            session: Mutex::new(session),
            generation: AtomicU64::new(0),
            reminders_changed: tokio::sync::Notify::new(),
            weread: Default::default(),
            updates: cache.join("updates"),
            updating: Mutex::new(()),
            maimemo_refresh: Mutex::new(()),
        })
    }

    pub fn is_paired(&self) -> bool {
        self.paired.load(Ordering::Acquire)
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub fn ensure_current(&self, generation: u64) -> Result<()> {
        if generation != self.generation() {
            return Err(CHANGED);
        }
        Ok(())
    }

    // The final check and the operation (notably spawning the installer) are indivisible
    // with respect to pairing, revocation and refresh.
    pub async fn current<T>(
        &self,
        generation: u64,
        f: impl FnOnce(&mut Session) -> Result<T>,
    ) -> Result<T> {
        let mut slot = self.session.lock().await;
        self.ensure_current(generation)?;
        f(slot.as_mut().ok_or(UNPAIRED)?)
    }

    pub async fn status(&self) -> Status {
        self.session
            .lock()
            .await
            .as_ref()
            .map(Session::status)
            .unwrap_or_default()
    }

    pub async fn pair(&self, base: &str, code: &str, name: &str) -> Result<Status> {
        let base = normalize_base(base)?;
        let name = name.trim();
        let code = code.trim();
        if name.is_empty()
            || name.encode_utf16().count() > 80
            || name.chars().any(char::is_control)
            || !(8..=128).contains(&code.len())
            || !code.is_ascii()
        {
            return Err("请检查配对码和设备名称");
        }
        let mut slot = self.session.lock().await;
        let response = self
            .client
            .post(endpoint(base.as_str(), "/api/mobile/v1/pair")?)
            .timeout(Duration::from_secs(20))
            .json(
                &json!({"code": code, "name": name, "platform": "windows", "appVersion": self.version}),
            )
            .send()
            .await
            .map_err(|_| NETWORK)?;
        match response.status() {
            StatusCode::CREATED => (),
            StatusCode::UNAUTHORIZED => return Err("配对码无效或已过期"),
            StatusCode::TOO_MANY_REQUESTS => return Err("配对尝试过多，请稍后重试"),
            _ => return Err("配对失败，请检查服务地址和网关配置"),
        }
        let tokens = Tokens::read(response).await?;
        let session = Session {
            saved: Saved {
                base: base.into(),
                device_name: name.to_owned(),
                device_id: tokens.device_id,
                refresh_token: tokens.refresh_token,
            },
            access: Some(tokens.access_token),
            offer: None,
        };
        self.store.save(&session.saved)?;
        let status = session.status();
        self.weread.clear();
        *slot = Some(session);
        self.paired.store(true, Ordering::Release);
        self.generation.fetch_add(1, Ordering::Release);
        self.reminders_changed.notify_one();
        Ok(status)
    }

    fn detach(&self, slot: &mut Option<Session>) -> Result<()> {
        self.weread.clear();
        *slot = None;
        self.paired.store(false, Ordering::Release);
        self.generation.fetch_add(1, Ordering::Release);
        self.reminders_changed.notify_one();
        self.store.clear()
    }

    pub async fn unpair(&self) -> Result<()> {
        let mut slot = self.session.lock().await;
        let old = slot.take();
        let cleared = self.detach(&mut slot);
        drop(slot);
        if let Some(old) = old {
            let _ = tokio::time::timeout(
                Duration::from_secs(5),
                old.revoke(&self.client, &self.version),
            )
            .await;
        }
        cleared
    }

    // Only the rotating call holds this mutex over network I/O. Other business
    // requests may be in flight. A late 401 can only refresh the token it used.
    pub async fn authorized(
        &self,
        generation: u64,
        build: impl Fn(&Client, &str) -> Result<RequestBuilder>,
    ) -> Result<Authorized> {
        let mut failed = None;
        loop {
            let mut slot = self.session.lock().await;
            self.ensure_current(generation)?;
            let session = slot.as_mut().ok_or(UNPAIRED)?;
            if session.access.is_none() || session.access == failed {
                if let Err(err) = session.rotate(&self.client, &self.version).await {
                    if err == UNPAIRED {
                        self.detach(&mut slot)?;
                    }
                    return Err(err);
                }
                if let Err(err) = self.store.save(&session.saved) {
                    // The server already consumed the previous refresh token.
                    self.detach(&mut slot)?;
                    return Err(err);
                }
            }
            let access = session.access.clone().ok_or(UNPAIRED)?;
            let refresh = session.saved.refresh_token.clone();
            let request = build(&self.client, session.base())?.bearer_auth(&access);
            drop(slot);
            let response = request.send().await.map_err(|_| NETWORK)?;
            self.ensure_current(generation)?;
            if response.status() != StatusCode::UNAUTHORIZED || failed.is_some() {
                return Ok(Authorized {
                    response,
                    access,
                    refresh,
                });
            }
            failed = Some(access);
        }
    }
}
