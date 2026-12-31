use crate::{
    session::{Bridge, NETWORK, UNPAIRED},
    Result,
};
use reqwest::{Method, Response, Url};
use serde::Serialize;
use serde_json::Value;
use std::{collections::BTreeMap, net::Ipv4Addr};

const BAD_BASE: &str = "请使用 HTTPS 或本机、私网 IPv4 的 HTTP 服务地址";
const BAD_PATH: &str = "只允许 Mobile v1 业务路径";
const BAD_HEADER: &str = "请求头不符合 Mobile v1 白名单";
const TOO_LARGE: &str = "响应过大";
const BAD_BODY: &str = "请提供有效的 JSON 对象";
const SECRET: &str = "服务端返回了敏感数据";

pub type Query = BTreeMap<String, Value>;
pub type Headers = BTreeMap<String, String>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponse {
    pub status: u16,
    content_type: String,
    pub body_text: String,
    headers: Headers,
}

fn plain_path(s: &str) -> bool {
    !s.contains("//")
        && !s.contains("..")
        && !s.split('/').any(|part| part == ".")
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"/-._~".contains(&c))
}

pub fn normalize_base(raw: &str) -> Result<Url> {
    let (scheme, rest) = raw.split_once("://").ok_or(BAD_BASE)?;
    let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
    if raw.len() > 2048
        || authority.is_empty()
        || authority.contains(['@', '%', '\\', '?', '#'])
        || path.starts_with('/')
        || !plain_path(path)
    {
        return Err(BAD_BASE);
    }
    let mut url = Url::parse(raw).map_err(|_| BAD_BASE)?;
    let host = url.host_str().ok_or(BAD_BASE)?;
    // Compare with raw authority before accepting WHATWG normalization (e.g. 127.1,
    // integer, hex and octal IPv4 forms, whitespace, userinfo or empty ports).
    let expected = match url.port() {
        Some(0) => return Err(BAD_BASE),
        Some(port) => format!("{host}:{port}"),
        None => host.to_owned(),
    };
    let default_port = match url.scheme() {
        "https" => 443,
        "http"
            if host == "localhost"
                || host
                    .parse::<Ipv4Addr>()
                    .is_ok_and(|ip| ip == Ipv4Addr::LOCALHOST || ip.is_private()) =>
        {
            80
        }
        _ => return Err(BAD_BASE),
    };
    if !scheme.eq_ignore_ascii_case(url.scheme())
        || host.ends_with('.')
        || (!authority.eq_ignore_ascii_case(&expected)
            && !authority.eq_ignore_ascii_case(&format!("{host}:{default_port}")))
    {
        return Err(BAD_BASE);
    }
    if !url.path().ends_with('/') {
        url.path_segments_mut().map_err(|_| BAD_BASE)?.push("");
    }
    Ok(url)
}

// All callers supply a normalized base. Keep the slash separating a gateway prefix
// from the route, and verify the resulting destination before attaching any bearer.
pub fn endpoint(base: &str, path: &str) -> Result<Url> {
    let relative = path.strip_prefix("/api/mobile/v1/").ok_or(BAD_PATH)?;
    let root = Url::parse(base).map_err(|_| BAD_BASE)?;
    let expected_path = format!("{}api/mobile/v1/{relative}", root.path());
    let url = root.join(&path[1..]).map_err(|_| BAD_PATH)?;
    if url.origin() != root.origin()
        || url.path() != expected_path
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(BAD_PATH);
    }
    Ok(url)
}

fn business_path(path: &str) -> Result<()> {
    let route = path.strip_prefix("/api/mobile/v1/").ok_or(BAD_PATH)?;
    // Only the opaque reminder key may contain encoded punctuation. Never
    // decode it into a path or accept encoded dot segments / backslashes.
    if let Some(key) = route
        .strip_prefix("reminders/")
        .and_then(|s| s.strip_suffix("/action"))
    {
        let decoded = key
            .to_ascii_lowercase()
            .replace("%3a", ":")
            .replace("%2f", "/");
        if !decoded.contains(':')
            || decoded.contains("http:")
            || decoded.contains("https:")
            || decoded
                .split('/')
                .any(|part| part == "." || part.is_empty())
        {
            return Err(BAD_PATH);
        }
        let mut bytes = key.bytes();
        if path.len() > 2048 || key.is_empty() || key.contains("..") || key == "." {
            return Err(BAD_PATH);
        }
        while let Some(b) = bytes.next() {
            if b == b'%' {
                let escape = [bytes.next().ok_or(BAD_PATH)?, bytes.next().ok_or(BAD_PATH)?]
                    .map(|c| c.to_ascii_lowercase());
                if !matches!(&escape, b"3a" | b"2b" | b"2f" | b"40") {
                    return Err(BAD_PATH);
                }
            } else if !b.is_ascii_alphanumeric() && !b"-._~:+".contains(&b) {
                return Err(BAD_PATH);
            }
        }
        return Ok(());
    }
    let first = route.split('/').next().ok_or(BAD_PATH)?;
    // A conversation id may contain a literal colon or encodeURIComponent's %3A.
    // Keep every other escape (including %25 and encoded route names) out.
    let decoded = path.to_ascii_lowercase().replace("%3a", ":");
    if path.len() > 2048
        || first.is_empty()
        || path.ends_with('/')
        || matches!(
            first.to_ascii_lowercase().as_str(),
            "pair" | "token" | "session"
        )
        || decoded.contains("http:")
        || decoded.contains("https:")
        || !plain_path(&decoded.replace(':', "_"))
    {
        return Err(BAD_PATH);
    }
    Ok(())
}

fn check_headers(headers: Headers) -> Result<Option<String>> {
    let mut key = None;
    for (name, value) in headers {
        let lower = value.to_ascii_lowercase();
        match name.to_ascii_lowercase().as_str() {
            "accept" if matches!(lower.as_str(), "application/json" | "*/*") => {}
            "content-type"
                if matches!(
                    lower.as_str(),
                    "application/json"
                        | "application/json; charset=utf-8"
                        | "application/json;charset=utf-8"
                ) => {}
            "idempotency-key"
                if key.is_none()
                    && value.len() <= 128
                    && value
                        .as_bytes()
                        .first()
                        .is_some_and(u8::is_ascii_alphanumeric)
                    && value
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b)) =>
            {
                key = Some(value)
            }
            _ => return Err(BAD_HEADER),
        }
    }
    Ok(key)
}

fn encode_query(query: Query) -> Result<Vec<(String, String)>> {
    query
        .into_iter()
        .map(|(k, v)| {
            let value = match v {
                Value::String(s) => s,
                Value::Number(_) | Value::Bool(_) => v.to_string(),
                _ => return Err("查询参数仅支持字符串、数字和布尔值"),
            };
            Ok((k, value))
        })
        .collect()
}

pub async fn read_limited(response: &mut Response, limit: usize) -> Result<Vec<u8>> {
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(TOO_LARGE);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        if chunk.len() > limit - bytes.len() {
            return Err(TOO_LARGE);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

pub async fn request(
    bridge: &Bridge,
    method: &str,
    path: &str,
    query: Option<Query>,
    headers: Option<Headers>,
    body: Option<Value>,
) -> Result<ApiResponse> {
    let generation = bridge.generation();
    let method = match method {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => return Err("不支持的请求方法"),
    };
    business_path(path)?;
    let idempotency_key = check_headers(headers.unwrap_or_default())?;
    let query = encode_query(query.unwrap_or_default())?;
    let body = match body {
        Some(Value::String(text)) => Some(serde_json::from_str(&text).map_err(|_| BAD_BODY)?),
        other => other,
    };
    if body
        .as_ref()
        .is_some_and(|value| !value.is_object() || method == Method::GET)
    {
        return Err(BAD_BODY);
    }
    let result = bridge
        .authorized(generation, |client, base| {
            let mut url = endpoint(base, path)?;
            if !query.is_empty() {
                url.query_pairs_mut().extend_pairs(&query);
            }
            let accept = if method == Method::GET
                && path.starts_with("/api/mobile/v1/knowledge/items/")
                && path.ends_with("/markdown")
            {
                "text/markdown, application/json"
            } else {
                "application/json"
            };
            let mut req = client.request(method.clone(), url).header("Accept", accept);
            if let Some(key) = &idempotency_key {
                req = req.header("Idempotency-Key", key);
            }
            if let Some(value) = &body {
                req = req.json(value);
            }
            Ok(req)
        })
        .await;
    let mut reply = match result {
        Err(UNPAIRED) => {
            return Ok(ApiResponse {
                status: 401,
                content_type: "application/json".into(),
                body_text: r#"{"error":"pairing_required"}"#.into(),
                headers: Headers::from([("content-type".into(), "application/json".into())]),
            })
        }
        other => other?,
    };
    let status = reply.response.status().as_u16();
    let mut headers = Headers::new();
    for key in [
        "content-type",
        "etag",
        "x-release-version",
        "x-release-sha256",
        "content-length",
    ] {
        if let Some(value) = reply
            .response
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
        {
            if reply.echoed(value) {
                return Err(SECRET);
            }
            headers.insert(key.to_string(), value.to_string());
        }
    }
    let bytes = read_limited(&mut reply.response, 8 * 1024 * 1024).await?;
    let body_text = String::from_utf8(bytes).map_err(|_| "仅支持 UTF-8 文本响应")?;
    if reply.echoed(&body_text) {
        return Err(SECRET);
    }
    if let Ok(json) = serde_json::from_str::<Value>(&body_text) {
        let decoded = json.to_string();
        if reply.echoed(&decoded)
            || decoded.contains(r#""accessToken":"#)
            || decoded.contains(r#""refreshToken":"#)
        {
            return Err(SECRET);
        }
    }
    bridge.ensure_current(generation)?;
    let content_type = headers.get("content-type").cloned().unwrap_or_default();
    Ok(ApiResponse {
        status,
        content_type,
        body_text,
        headers,
    })
}
