use crate::{api::normalize_base, Result};
use std::{
    ptr::{null, null_mut},
    time::{Duration, Instant},
};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{HWND, LPARAM, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::{Input::KeyboardAndMouse::SetFocus, WindowsAndMessaging::*},
    },
};

const TOKEN: i32 = 101;
const DESTINATION: i32 = 102;
const SAVE: i32 = 103;
const TIMEOUT: Duration = Duration::from_secs(300);
const UNAVAILABLE: &str = "无法打开 Windows 授权弹窗。";

struct Prompt {
    destination: Vec<u16>,
    started: Instant,
    input: Option<String>,
}

pub(super) fn prompt(base: String) -> Result<Option<String>> {
    if !normalize_base(&base).is_ok_and(|url| url.scheme() == "https" && url.as_str() == base) {
        return Err("请先配对可信的 HTTPS 服务，再更新墨墨授权。");
    }
    let mut state = Prompt {
        destination: base.encode_utf16().chain([0]).collect(),
        started: Instant::now(),
        input: None,
    };
    // The dialog and message loop live on this blocking worker. No owner HWND
    // means that Windows never disables the Tauri main window.
    let result = unsafe {
        DialogBoxParamW(
            GetModuleHandleW(null()),
            w!("MAIMEMO"),
            null_mut(),
            Some(callback),
            (&raw mut state) as LPARAM,
        )
    };
    match result as i32 {
        SAVE => Ok(state.input),
        IDCANCEL => Ok(None),
        _ => Err(UNAVAILABLE),
    }
}

// SAFETY: DialogBoxParamW is synchronous. The stack-owned Prompt outlives
// every callback and is only accessed from this dialog's thread.
unsafe extern "system" fn callback(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> isize {
    match msg {
        WM_INITDIALOG => {
            let state = l as *mut Prompt;
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, l);
            if GetWindowLongPtrW(hwnd, GWLP_USERDATA) != l
                || SetDlgItemTextW(hwnd, DESTINATION, (*state).destination.as_ptr()) == 0
                || SetTimer(hwnd, 1, TIMEOUT.as_millis() as u32, None) == 0
            {
                EndDialog(hwnd, -1);
                return 1;
            }
            SetFocus(GetDlgItem(hwnd, TOKEN));
            return 0;
        }
        WM_CLOSE => {}
        WM_TIMER if w == 1 => {}
        WM_COMMAND if w as i32 == IDCANCEL => {}
        WM_COMMAND if w as i32 == SAVE && l != 0 && l == GetDlgItem(hwnd, SAVE) as LPARAM => {
            let state = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Prompt;
            if !state.is_null() && (*state).started.elapsed() < TIMEOUT {
                // Read only this masked edit after an explicit Save click. One
                // extra character ensures overlong input cannot pass truncated.
                let mut buf = [0u16; 4098];
                let len = GetDlgItemTextW(hwnd, TOKEN, buf.as_mut_ptr(), buf.len() as i32) as usize;
                (*state).input = Some(String::from_utf16(&buf[..len]).unwrap_or_default());
                EndDialog(hwnd, SAVE as isize);
                return 1;
            }
        }
        _ => return 0,
    }
    EndDialog(hwnd, IDCANCEL as isize);
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Case {
        state: Prompt,
        action: u32,
    }

    // Exercise the linked dialog resource and real controls before Windows
    // displays the window. Never inspect another window or use the clipboard.
    unsafe extern "system" fn exercise(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> isize {
        if msg != WM_INITDIALOG {
            return callback(hwnd, msg, w, l);
        }
        let case = l as *mut Case;
        callback(hwnd, msg, w, (&raw mut (*case).state) as LPARAM);
        let edit = GetDlgItem(hwnd, TOKEN);
        let button = GetDlgItem(hwnd, SAVE);
        if edit.is_null()
            || button.is_null()
            || GetWindowLongW(edit, GWL_STYLE) & ES_PASSWORD == 0
            || GetWindowLongW(GetDlgItem(hwnd, DESTINATION), GWL_STYLE) & ES_READONLY == 0
            || SetDlgItemTextW(hwnd, TOKEN, w!("synthetic")) == 0
        {
            EndDialog(hwnd, -1);
            return 1;
        }
        match (*case).action {
            BM_CLICK => {
                SendMessageW(button, BM_CLICK, 0, 0);
            }
            WM_CLOSE => {
                SendMessageW(hwnd, WM_CLOSE, 0, 0);
            }
            WM_TIMER => {
                SendMessageW(hwnd, WM_TIMER, 1, 0);
            }
            _ => {
                SendMessageW(GetDlgItem(hwnd, IDCANCEL), BM_CLICK, 0, 0);
            }
        }
        1
    }

    #[test]
    fn maimemo_native_mask_and_only_save_reads_input() {
        for action in [BM_CLICK, WM_CLOSE, WM_TIMER, WM_COMMAND] {
            let mut case = Case {
                state: Prompt {
                    destination: "https://example.invalid/"
                        .encode_utf16()
                        .chain([0])
                        .collect(),
                    started: Instant::now(),
                    input: None,
                },
                action,
            };
            let result = unsafe {
                DialogBoxParamW(
                    GetModuleHandleW(null()),
                    w!("MAIMEMO"),
                    null_mut(),
                    Some(exercise),
                    (&raw mut case) as LPARAM,
                )
            };
            if action == BM_CLICK {
                assert!(
                    result == SAVE as isize && case.state.input.as_deref() == Some("synthetic")
                );
            } else {
                assert!(result == IDCANCEL as isize && case.state.input.is_none());
            }
        }
    }
}
