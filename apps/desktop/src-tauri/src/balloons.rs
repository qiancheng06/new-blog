use crate::{
    prefs,
    reminders::{digest, Delivered, Reminder},
    tray, Bridge,
};
use std::{
    collections::VecDeque,
    path::PathBuf,
    ptr::{null, null_mut},
    time::Instant,
};
use tauri::{AppHandle, Manager, Url};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        UI::{Shell::*, WindowsAndMessaging::*},
    },
};

const CALLBACK: u32 = WM_APP + 1;
const RESULT: u32 = WM_APP + 2;

// Shell may send callbacks synchronously. Queue them for the owner loop;
// never lock application state or run Tauri inside a Windows callback.
unsafe extern "system" fn callback(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if msg == CALLBACK {
        PostMessageW(null_mut(), RESULT, w, l);
        return 0;
    }
    DefWindowProcW(hwnd, msg, w, l)
}

fn wide<const N: usize>(s: &str) -> [u16; N] {
    let mut buf = [0; N];
    for (i, c) in s.encode_utf16().take(N - 1).enumerate() {
        buf[i] = c;
    }
    if (0xd800..=0xdbff).contains(&buf[N - 2]) {
        buf[N - 2] = 0;
    }
    buf
}

pub struct Balloons {
    hwnd: HWND,
    generation: u64,
    owner: String,
    queue: VecDeque<Reminder>,
    current: Option<(Reminder, Instant)>,
    id: u32,
    delivered: Delivered,
    path: PathBuf,
}

impl Balloons {
    pub fn new(dir: PathBuf) -> Self {
        // A message-only STATIC window is created, subclassed and destroyed
        // exclusively on this thread. No HWND crosses a thread boundary.
        let hwnd = unsafe {
            let window = CreateWindowExW(
                0,
                w!("STATIC"),
                null(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                null_mut(),
                null_mut(),
                null(),
            );
            if !window.is_null()
                && SetWindowLongPtrW(window, GWLP_WNDPROC, callback as *const () as _) == 0
            {
                DestroyWindow(window);
                null_mut()
            } else {
                window
            }
        };
        let path = dir.join("desktop-delivered.json");
        let delivered = std::fs::read(&path)
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or_default();
        Self {
            hwnd,
            generation: 0,
            owner: String::new(),
            queue: VecDeque::new(),
            current: None,
            id: 0,
            delivered,
            path,
        }
    }

    pub fn replace(&mut self, g: u64, owner: String, due: VecDeque<Reminder>) {
        if g != self.generation
            || self
                .current
                .as_ref()
                .is_some_and(|(r, _)| !due.iter().any(|d| d.delivery_key == r.delivery_key))
        {
            self.clear();
        }
        self.generation = g;
        self.owner = owner;
        self.queue = due;
    }

    pub fn timeout(&self) -> u32 {
        if self.current.is_some() {
            1000
        } else {
            u32::MAX
        }
    }

    fn data(&self) -> NOTIFYICONDATAW {
        NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: self.hwnd,
            uID: self.id,
            ..Default::default()
        }
    }
    fn clear(&mut self) {
        if self.current.take().is_some() {
            unsafe {
                Shell_NotifyIconW(NIM_DELETE, &self.data());
            }
        }
    }

    pub fn tick(&mut self, app: &AppHandle) {
        if app.state::<Bridge>().generation() != self.generation || self.hwnd.is_null() {
            self.queue.clear();
            self.clear();
            return;
        }
        if let Some((_, start)) = &self.current {
            if start.elapsed().as_secs() < 45 {
                return;
            }
            self.clear();
        }
        while let Some(r) = self.queue.pop_front() {
            let key = digest(&self.owner, &r.delivery_key);
            if self.delivered.contains(&key) {
                continue;
            }
            self.id = self.id.wrapping_add(1);
            let data = NOTIFYICONDATAW {
                uFlags: NIF_MESSAGE | NIF_ICON | NIF_INFO | NIF_TIP,
                uCallbackMessage: CALLBACK,
                hIcon: unsafe { LoadIconW(null_mut(), IDI_INFORMATION) },
                szTip: wide("Today"),
                szInfoTitle: wide(&r.title),
                szInfo: wide(if r.body.is_empty() { &r.title } else { &r.body }),
                dwInfoFlags: NIIF_INFO,
                ..self.data()
            };
            if unsafe { Shell_NotifyIconW(NIM_ADD, &data) } != 0 {
                self.current = Some((r, Instant::now()));
                self.delivered.record(key);
                let _ = prefs::save(&self.path, &self.delivered);
                break;
            }
        }
    }

    pub fn handle(&mut self, app: &AppHandle, msg: &MSG) -> bool {
        if msg.message != RESULT || !msg.hwnd.is_null() {
            return false;
        }
        if msg.wParam as u32 != self.id {
            return true;
        }
        match msg.lParam as u32 {
            NIN_BALLOONUSERCLICK | WM_LBUTTONUP => {
                if let Some((r, _)) = &self.current {
                    if let Some(route) = r.route() {
                        let url = Url::parse(&format!("http://tauri.localhost{route}"));
                        let handle = app.clone();
                        let generation = self.generation;
                        let _ = app.run_on_main_thread(move || {
                            if handle.state::<Bridge>().generation() != generation {
                                return;
                            }
                            tray::show(&handle, false, false);
                            if let (Some(window), Ok(url)) =
                                (handle.get_webview_window("main"), url)
                            {
                                let _ = window.navigate(url);
                            }
                        });
                    }
                }
                self.clear();
            }
            NIN_BALLOONHIDE | NIN_BALLOONTIMEOUT => self.clear(),
            _ => {}
        }
        true
    }
}

impl Drop for Balloons {
    fn drop(&mut self) {
        self.clear();
        if !self.hwnd.is_null() {
            unsafe {
                DestroyWindow(self.hwnd);
            }
        }
    }
}
