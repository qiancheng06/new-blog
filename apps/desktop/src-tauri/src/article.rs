//! The local UI may open a *stored article*, never an arbitrary browser target.
//! Re-read by id to bind the displayed address to the current paired workspace.
use crate::{api, life_video, session::Bridge, Result};
use reqwest::Url;
use serde::Deserialize;
use tauri::State;

#[derive(Deserialize)]
struct Detail {
    item: Article,
}

#[derive(Deserialize)]
struct Article {
    id: String,
    source: String,
    url: String,
}

fn address(item: &Article, id: &str, expected: &str) -> Option<Url> {
    let raw = &item.url;
    if item.id != id
        || item.source != "web"
        || raw != expected
        || raw.contains(['\\', '"', '<', '>'])
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return None;
    }
    let authority = raw.strip_prefix("https://")?.split(['/', '?', '#']).next()?;
    if authority.is_empty() || !authority
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
    {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    let host = url.domain()?; // excludes IP literals, including legacy numeric forms
    if !host.contains('.')
        || host.split('.').any(|s| s.is_empty() || s.starts_with('-') || s.ends_with('-'))
        || [
            "localhost", "local", "internal", "lan", "home",
            "bilibili.com", "b23.tv", "douyin.com", "iesdouyin.com",
        ]
        .iter()
        .any(|&domain| host == domain || host.ends_with(&format!(".{domain}")))
    {
        return None;
    }
    Some(url)
}

#[tauri::command]
pub async fn desktop_open_knowledge_article(
    bridge: State<'_, Bridge>,
    id: String,
    url: String,
) -> Result<()> {
    const INVALID: &str = "无法确认知识库网页地址";
    if id.is_empty() || !id.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_:".contains(&c)) {
        return Err(INVALID);
    }
    let generation = bridge.generation();
    let path = format!("/api/mobile/v1/knowledge/items/{id}");
    let reply = api::request(&bridge, "GET", &path, None, None, None).await?;
    if reply.status != 200 {
        return Err(INVALID);
    }
    let detail: Detail = serde_json::from_str(&reply.body_text).map_err(|_| INVALID)?;
    let target = address(&detail.item, &id, &url).ok_or(INVALID)?;
    bridge.ensure_current(generation)?;
    if !life_video::launch_browser(target.as_str()) {
        return Err("无法打开系统浏览器");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_matching_web_articles_can_reach_the_browser() {
        let good = "https://docs.example.org/read?a=2#intro";
        let mut item = Article { id: "a".into(), source: "web".into(), url: good.into() };
        assert_eq!(address(&item, "a", good).unwrap().as_str(), good);
        assert!(address(&item, "b", good).is_none());
        assert!(address(&item, "a", "https://other.example/").is_none());
        item.source = "douyin".into();
        assert!(address(&item, "a", good).is_none());
        item.source = "web".into();
        for bad in [
            "javascript:alert(1)", "file:///C:/", "http://example.org",
            "https://x@example.org/", "https://example.org:443/", "https://example.org\\a",
            "https://example.org/\0b", "https://example.org/\" --option",
            "https://127.1/", "https://[::1]/", "https://0x7f000001/", "https://tauri.localhost/",
            "https://www.bilibili.com/other", "https://v.douyin.com/user", "https://B23.tv/a",
            "https://douyin.com./", "https://%62%32%33.tv/a",
        ] {
            item.url = bad.into();
            assert!(address(&item, "a", bad).is_none());
        }
    }
}
