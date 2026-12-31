//! Only canonical video links reach the system browser. No shell command,
//! arbitrary URL, credentials, network probe or WebView navigation.
fn positive(value: &str, limit: usize) -> bool {
    !value.is_empty()
        && value.len() <= limit
        && !value.starts_with('0')
        && value.bytes().all(|b| b.is_ascii_digit())
}

fn allowed(url: &str) -> bool {
    if let Some(path) = url.strip_prefix("https://www.bilibili.com/video/BV") {
        let (id, query) = path.split_once('?').unwrap_or((path, ""));
        if id.len() != 10 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return false;
        }
        if query.is_empty() {
            return !path.contains('?');
        }
        let (mut part, mut time) = (false, false);
        return query.split('&').all(|pair| match pair.split_once('=') {
            Some(("p", n)) if !part => {
                part = true;
                positive(n, 9)
            }
            Some(("t", n)) if !time => {
                time = true;
                positive(n, 9)
            }
            _ => false,
        });
    }
    if let Some(id) = url.strip_prefix("https://www.douyin.com/video/") {
        return positive(id, 20);
    }
    ["https://b23.tv/", "https://v.douyin.com/"]
        .iter()
        .any(|host| {
            url.strip_prefix(host).is_some_and(|code| {
                (1..=80).contains(&code.len())
                    && code
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            })
        })
}

fn open_video(url: &str, launch: impl FnOnce(&str) -> bool) -> Result<(), String> {
    if !allowed(url) {
        return Err("不是受支持的视频链接".into());
    }
    if !launch(url) {
        return Err("系统浏览器未能打开视频".into());
    }
    Ok(())
}

#[tauri::command]
pub fn desktop_open_video_url(url: String) -> Result<(), String> {
    open_video(&url, launch_browser)
}

#[cfg(windows)]
pub(crate) fn launch_browser(url: &str) -> bool {
    use std::ptr::{null, null_mut};
    use windows_sys::{
        core::w,
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    };

    let address: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // SAFETY: address and the verb are NUL-terminated and live through the
    // call. Callers supply only a validated, serialized HTTPS address.
    unsafe {
        ShellExecuteW(
            null_mut(),
            w!("open"),
            address.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        ) as isize
            > 32
    }
}

#[cfg(not(windows))]
pub(crate) fn launch_browser(_: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::open_video;

    #[test]
    fn launches_only_the_validated_address_and_propagates_failure() {
        for url in [
            "https://www.bilibili.com/video/BV1ab2CD3ef4",
            "https://www.bilibili.com/video/BV1ab2CD3ef4?p=2&t=19",
            "https://www.douyin.com/video/1234567890123456789",
            "https://b23.tv/A-b_C1",
            "https://v.douyin.com/D3mO",
        ] {
            let mut seen = String::new();
            open_video(url, |address| {
                seen.push_str(address);
                true
            })
            .unwrap();
            assert_eq!(seen, url);
            assert!(open_video(url, |_| false).is_err());
        }
    }

    #[test]
    fn refuses_non_video_paths_and_untrusted_arguments_before_launch() {
        for url in [
            "http://b23.tv/abc",
            "https://b23.tv:443/abc",
            "https://b23.tv@evil.test/abc",
            "https://b23.tv.evil.test/abc",
            "https://v.douyin.com/abc%2Fetc",
            "https://v.douyin.com/abc/..",
            "https://v.douyin.com/abc\\tail",
            "https://b23.tv/A\0B",
            "https://b23.tv/A --foo",
            "https://b23.tv/A?redirect=evil",
            "https://www.douyin.com/user/123",
            "https://www.douyin.com/video/123#x",
            "https://www.bilibili.com/video/BVshort",
            "https://www.bilibili.com/video/BV1ab2CD3ef4?p=0",
            "https://www.bilibili.com/video/BV1ab2CD3ef4?p=1&p=2",
            "https://www.bilibili.com/video/BV1ab2CD3ef4?t=3&spm=4",
        ] {
            assert!(open_video(url, |_| panic!("unexpected browser")).is_err());
        }
    }
}
