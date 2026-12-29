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
        UI::{Input::KeyboardAndMouse::SetFocus, Shell::ShellExecuteW, WindowsAndMessaging::*},
    },
};

const TOKEN_PAGE: &str = "https://open.maimemo.com/open/api/v1/tokens/openapi";
const OPEN_PAGE: u32 = WM_APP + 1;
const ADDRESS: i32 = 100;
const TOKEN: i32 = 101;
const DESTINATION: i32 = 102;
const SAVE: i32 = 103;
const GUIDE: i32 = 104;
const TIMEOUT: Duration = Duration::from_secs(300);
const UNAVAILABLE: &str = "无法打开 Windows 授权弹窗。";

struct Prompt {
    destination: Vec<u16>,
    started: Instant,
    input: Option<String>,
    open: Option<Box<dyn FnOnce(&'static str) -> bool>>,
}

impl Prompt {
    fn new(base: &str, open: impl FnOnce(&'static str) -> bool + 'static) -> Result<Self> {
        if !normalize_base(base).is_ok_and(|url| url.scheme() == "https" && url.as_str() == base) {
            return Err("请先配对可信的 HTTPS 服务，再更新墨墨授权。");
        }
        Ok(Self {
            destination: wide(base),
            started: Instant::now(),
            input: None,
            open: Some(Box::new(open)),
        })
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

unsafe fn manual_hint(hwnd: HWND) {
    SetDlgItemTextW(
        hwnd,
        GUIDE,
        w!("1. 浏览器启动失败，请复制下方网址，在系统浏览器中手动打开。"),
    );
}

pub(super) fn prompt(base: String) -> Result<Option<String>> {
    let mut state = Prompt::new(&base, |page| unsafe {
        // Only the fixed HTTPS page goes to the default handler. No shell
        // command, arguments, user input or paired address are passed.
        ShellExecuteW(
            null_mut(),
            w!("open"),
            wide(page).as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        ) as isize
            > 32
    })?;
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
            let edit = GetDlgItem(hwnd, TOKEN);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, l);
            if GetWindowLongPtrW(hwnd, GWLP_USERDATA) != l
                || edit.is_null()
                || GetWindowLongW(edit, GWL_STYLE) & ES_PASSWORD == 0
                || SetDlgItemTextW(hwnd, ADDRESS, wide(TOKEN_PAGE).as_ptr()) == 0
                || SetDlgItemTextW(hwnd, DESTINATION, (*state).destination.as_ptr()) == 0
                || SetTimer(hwnd, 1, TIMEOUT.as_millis() as u32, None) == 0
            {
                EndDialog(hwnd, -1);
                return 1;
            }
            // Finish initial focus before handing off to the system browser.
            // Never refocus the dialog when the browser opens or returns.
            SetFocus(edit);
            if PostMessageW(hwnd, OPEN_PAGE, 0, 0) == 0 {
                (*state).open = None;
                manual_hint(hwnd);
            }
            return 0;
        }
        OPEN_PAGE => {
            let state = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Prompt;
            if !state.is_null() && (*state).started.elapsed() < TIMEOUT {
                // Consume the launch before calling Windows, which can re-enter this callback.
                if let Some(open) = (*state).open.take() {
                    if !open(TOKEN_PAGE) {
                        manual_hint(hwnd);
                    }
                }
            }
            return 1;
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
    use std::{cell::RefCell, rc::Rc};

    struct Case {
        state: Prompt,
        action: u32,
        guide: String,
        address: String,
    }

    unsafe fn label(hwnd: HWND, id: i32) -> String {
        let mut text = [0u16; 128];
        let len = GetDlgItemTextW(hwnd, id, text.as_mut_ptr(), text.len() as i32);
        String::from_utf16_lossy(&text[..len as usize])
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
        let mut message = MSG::default();
        if edit.is_null()
            || button.is_null()
            || GetWindowLongW(edit, GWL_STYLE) & ES_PASSWORD == 0
            || GetWindowLongW(GetDlgItem(hwnd, DESTINATION), GWL_STYLE) & ES_READONLY == 0
            || GetWindowLongW(GetDlgItem(hwnd, ADDRESS), GWL_STYLE) & ES_READONLY == 0
            || PeekMessageW(&mut message, hwnd, OPEN_PAGE, OPEN_PAGE, PM_REMOVE) == 0
            || SetDlgItemTextW(hwnd, TOKEN, w!("synthetic")) == 0
        {
            EndDialog(hwnd, -1);
            return 1;
        }
        DispatchMessageW(&message);
        // Even a duplicate notification must not retry or steal focus.
        SendMessageW(hwnd, OPEN_PAGE, 0, 0);
        (*case).guide = label(hwnd, GUIDE);
        (*case).address = label(hwnd, ADDRESS);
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

    fn drive(action: u32, open: impl FnOnce(&'static str) -> bool + 'static) -> Case {
        let mut case = Case {
            state: Prompt::new("https://example.invalid/", open).unwrap(),
            action,
            guide: String::new(),
            address: String::new(),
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
            assert!(result == SAVE as isize && case.state.input.as_deref() == Some("synthetic"));
        } else {
            assert!(result == IDCANCEL as isize && case.state.input.is_none());
        }
        case
    }

    #[test]
    fn maimemo_native_mask_and_only_save_reads_input() {
        for action in [BM_CLICK, WM_CLOSE, WM_TIMER, WM_COMMAND] {
            drive(action, |_| true);
        }
    }

    #[test]
    fn maimemo_browser_once_with_fixed_url_and_manual_fallback() {
        let expected = "https://open.maimemo.com/open/api/v1/tokens/openapi";
        for success in [true, false] {
            let calls = Rc::new(RefCell::new(Vec::new()));
            let log = Rc::clone(&calls);
            let case = drive(BM_CLICK, move |page| {
                log.borrow_mut().push(page);
                success
            });
            assert!(calls.borrow().as_slice() == [expected]);
            assert!(case.address == expected);
            assert_eq!(case.guide.contains("启动失败"), !success);
            assert!(success || case.guide.contains("手动打开"));
        }
    }

    #[test]
    fn maimemo_invalid_service_never_arms_the_launcher() {
        for base in [
            "http://localhost/",
            "https://user@example.invalid/",
            "https://example.invalid/?a=1",
        ] {
            assert!(Prompt::new(base, |_| panic!("unexpected launch")).is_err());
        }
    }

    #[test]
    fn maimemo_concurrent_invocations_launch_once_and_cancel_without_writing() {
        use crate::{
            maimemo::run,
            tests::{server, Sandbox},
            Bridge,
        };
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc, Arc,
        };

        tauri::async_runtime::block_on(async {
            let dir = Sandbox::new();
            let bridge =
                Arc::new(Bridge::new(dir.0.clone(), dir.0.clone(), "1.0.9".into()).unwrap());
            let launches = Arc::new(AtomicUsize::new(0));
            let prompt = || {
                let calls = Arc::clone(&launches);
                move |_: String| {
                    Ok(drive(WM_CLOSE, move |_| {
                        calls.fetch_add(1, Ordering::SeqCst);
                        true
                    })
                    .state
                    .input)
                }
            };
            assert_eq!(run(&bridge, prompt()).await.status, "unpaired");
            assert_eq!(launches.load(Ordering::SeqCst), 0);

            let (base, srv) = server(vec![
                (201, br#"{"deviceId":"fixture","accessToken":"synthetic-access-test","refreshToken":"synthetic-refresh-test"}"#.to_vec()),
                (200, vec![]),
            ]);
            bridge.pair(&base, "ABCDEFGHJKLM", "test").await.unwrap();
            let (ready, started) = tokio::sync::oneshot::channel();
            let (resume, wait) = mpsc::channel();
            let copy = Arc::clone(&bridge);
            let calls = Arc::clone(&launches);
            let first = tokio::spawn(async move {
                run(&copy, move |_| {
                    let case = drive(WM_CLOSE, move |_| {
                        calls.fetch_add(1, Ordering::SeqCst);
                        let _ = ready.send(());
                        wait.recv_timeout(Duration::from_secs(5)).is_ok()
                    });
                    Ok(case.state.input)
                })
                .await
            });
            tokio::time::timeout(Duration::from_secs(5), started)
                .await
                .unwrap()
                .unwrap();
            assert_eq!(run(&bridge, prompt()).await.status, "busy");
            resume.send(()).unwrap();
            assert!(first.await.unwrap().cancelled);
            assert_eq!(launches.load(Ordering::SeqCst), 1);
            bridge.unpair().await.unwrap();
            // No request between the synthetic pairing and its revocation.
            assert!(srv.join().unwrap()[1]
                .starts_with("POST /persona-api/api/mobile/v1/session/revoke "));
        });
    }
}
