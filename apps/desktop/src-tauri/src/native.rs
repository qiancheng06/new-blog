use crate::{
    prefs::{self, Key, Preferences, Snapshot},
    reminders::Reminder,
    tray, Result,
};
use serde_json::Value;
use std::{
    collections::{HashMap, VecDeque},
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::{Path, PathBuf},
    ptr::{null, null_mut},
    sync::{atomic::AtomicBool, mpsc, Arc, Mutex},
    thread,
};
use tauri::AppHandle;
use tokio::sync::oneshot;
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{GetLastError, ERROR_ALREADY_EXISTS, ERROR_HOTKEY_ALREADY_REGISTERED, HANDLE},
        System::Threading::{CreateEventW, CreateMutexW, SetEvent},
        UI::{
            Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT},
            WindowsAndMessaging::*,
        },
    },
};

const FAILED: &str = "Windows 快捷键服务不可用";

fn owned(handle: HANDLE) -> std::io::Result<OwnedHandle> {
    if handle.is_null() {
        return Err(std::io::Error::last_os_error());
    }
    // SAFETY: only called for a new, non-null kernel handle.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}

pub struct Instance {
    _mutex: OwnedHandle,
    wake: OwnedHandle,
}

pub fn single_instance() -> std::io::Result<Instance> {
    // Create the auto-reset event first. A second process can signal it even
    // while the first process is still setting up Tauri and the session lock.
    unsafe {
        let wake = owned(CreateEventW(
            null(),
            0,
            0,
            w!("Local\\site.knotcloud.persona.workspace.wake"),
        ))?;
        let raw = CreateMutexW(
            null(),
            0,
            w!("Local\\site.knotcloud.persona.workspace.single-instance"),
        );
        let existing = GetLastError() == ERROR_ALREADY_EXISTS;
        let mutex = owned(raw)?;
        if existing {
            AllowSetForegroundWindow(ASFW_ANY);
            if SetEvent(wake.as_raw_handle()) == 0 {
                return Err(std::io::Error::last_os_error());
            }
            std::process::exit(0);
        }
        Ok(Instance {
            _mutex: mutex,
            wake,
        })
    }
}

enum Command {
    Patch(Value, oneshot::Sender<Result<Snapshot>>),
    Project(u64, String, VecDeque<Reminder>),
    Stop,
}

pub struct Native {
    _instance_mutex: OwnedHandle,
    pub quitting: AtomicBool,
    snapshot: Arc<Mutex<Snapshot>>,
    tx: mpsc::Sender<Command>,
    signal: Arc<OwnedHandle>,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
}

impl Native {
    pub fn start(app: AppHandle, instance: Instance, dir: PathBuf) -> std::io::Result<Self> {
        let signal = Arc::new(owned(unsafe { CreateEventW(null(), 0, 0, null()) })?);
        let event = signal.clone();
        let (tx, rx) = mpsc::channel();
        let (ready, init) = mpsc::sync_channel(1);
        let worker = thread::Builder::new()
            .name("today-native".into())
            .spawn(move || {
                let path = dir.join("desktop-prefs.json");
                let prefs = Preferences::load(&path);
                if !path.exists() {
                    let _ = prefs::save(&path, &prefs);
                }
                let mut keys = Keys::default();
                let initial = keys
                    .configure(prefs, None, &path)
                    .expect("initial bindings");
                let snapshot = Arc::new(Mutex::new(initial));
                if ready.send(snapshot.clone()).is_err() {
                    return;
                }
                let handles = [instance.wake.as_raw_handle(), event.as_raw_handle()];
                let mut balloons = crate::balloons::Balloons::new(dir);
                'wait: loop {
                    balloons.tick(&app);
                    // SAFETY: both handles outlive this loop, MSG is owned by this thread.
                    let wait = unsafe {
                        MsgWaitForMultipleObjects(
                            2,
                            handles.as_ptr(),
                            0,
                            balloons.timeout(),
                            QS_ALLINPUT,
                        )
                    };
                    match wait {
                        0 => dispatch(&app, false, false),
                        1 => {
                            while let Ok(cmd) = rx.try_recv() {
                                match cmd {
                                    Command::Stop => break 'wait,
                                    Command::Project(g, owner, due) => {
                                        balloons.replace(g, owner, due)
                                    }
                                    Command::Patch(patch, reply) => {
                                        let old = snapshot.lock().unwrap().clone();
                                        let result = old.prefs.patch(patch).and_then(|next| {
                                            keys.configure(next, Some(&old), &path)
                                        });
                                        if let Ok(next) = &result {
                                            *snapshot.lock().unwrap() = next.clone();
                                        } else if let Some(restored) = keys.restored.take() {
                                            *snapshot.lock().unwrap() = restored;
                                        }
                                        let _ = reply.send(result);
                                    }
                                }
                            }
                        }
                        2 => {}
                        windows_sys::Win32::Foundation::WAIT_TIMEOUT => continue,
                        _ => break,
                    }
                    let mut msg = MSG::default();
                    while unsafe { PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) } != 0 {
                        if msg.message == WM_HOTKEY {
                            let id = msg.wParam as i32;
                            if keys.summon == Some(id) {
                                dispatch(&app, true, false);
                            }
                            if keys.quick == Some(id) {
                                dispatch(&app, false, true);
                            }
                        } else if !balloons.handle(&app, &msg) {
                            unsafe {
                                DispatchMessageW(&msg);
                            }
                        }
                    }
                }
                let _ = keys.release_unused(None, None);
            })?;
        let snapshot = init.recv().map_err(std::io::Error::other)?;
        Ok(Self {
            _instance_mutex: instance._mutex,
            quitting: AtomicBool::new(false),
            snapshot,
            tx,
            signal,
            worker: Mutex::new(Some(worker)),
        })
    }

    pub fn snapshot(&self) -> Snapshot {
        self.snapshot.lock().unwrap().clone()
    }
    fn send(&self, cmd: Command) -> Result<()> {
        self.tx.send(cmd).map_err(|_| FAILED)?;
        if unsafe { SetEvent(self.signal.as_raw_handle()) } == 0 {
            return Err(FAILED);
        }
        Ok(())
    }
    pub async fn update(&self, patch: Value) -> Result<Snapshot> {
        let (tx, rx) = oneshot::channel();
        self.send(Command::Patch(patch, tx))?;
        rx.await.map_err(|_| FAILED)?
    }
    pub fn project(&self, g: u64, owner: String, due: VecDeque<Reminder>) {
        let _ = self.send(Command::Project(g, owner, due));
    }
    pub fn stop(&self) {
        if self.send(Command::Stop).is_ok() {
            if let Some(thread) = self.worker.lock().unwrap().take() {
                let _ = thread.join();
            }
        }
    }
}

fn dispatch(app: &AppHandle, toggle: bool, quick: bool) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || tray::show(&handle, toggle, quick));
}

#[derive(Default)]
struct Keys {
    restored: Option<Snapshot>,
    registered: HashMap<Key, i32>,
    sequence: i32,
    summon: Option<i32>,
    quick: Option<i32>,
}

impl Keys {
    fn acquire(&mut self, key: Key) -> Result<i32> {
        if let Some(id) = self.registered.get(&key) {
            return Ok(*id);
        }
        loop {
            self.sequence = self.sequence % 0xbfff + 1;
            if !self.registered.values().any(|id| *id == self.sequence) {
                break;
            }
        }
        unsafe {
            if RegisterHotKey(null_mut(), self.sequence, key.0 | MOD_NOREPEAT, key.1) == 0 {
                return Err(if GetLastError() == ERROR_HOTKEY_ALREADY_REGISTERED {
                    prefs::CONFLICT
                } else {
                    "Windows 无法注册该快捷键"
                });
            }
        }
        self.registered.insert(key, self.sequence);
        Ok(self.sequence)
    }

    fn release_unused(&mut self, a: Option<i32>, b: Option<i32>) -> Result<()> {
        self.registered.retain(|_, id| {
            Some(*id) == a || Some(*id) == b || unsafe { UnregisterHotKey(null_mut(), *id) } == 0
        });
        if self
            .registered
            .values()
            .any(|id| Some(*id) != a && Some(*id) != b)
        {
            Err("无法注销旧快捷键")
        } else {
            Ok(())
        }
    }

    fn configure(
        &mut self,
        prefs: Preferences,
        old: Option<&Snapshot>,
        path: &Path,
    ) -> Result<Snapshot> {
        // Stage new registrations while the old ones are still reserved.
        let mut quick = None;
        let mut summon = None;
        let q = prefs::select(prefs.quick_capture_hotkey.as_deref(), false, |key| {
            quick = Some(self.acquire(key)?);
            Ok(())
        });
        let s = prefs::select(
            prefs.summon_hotkey.as_deref(),
            !prefs.summon_hotkey_customized,
            |key| {
                let id = self.acquire(key)?;
                if Some(id) == quick {
                    return Err(prefs::CONFLICT);
                }
                summon = Some(id);
                Ok(())
            },
        );
        if let Some(previous) = old {
            let reject = if q.status == "conflict"
                && (previous.quick_capture_hotkey_status.active.is_some()
                    || prefs.quick_capture_hotkey != previous.prefs.quick_capture_hotkey)
            {
                q.message
            } else if s.status == "conflict"
                && (previous.hotkey_status.active.is_some()
                    || prefs.summon_hotkey != previous.prefs.summon_hotkey
                    || prefs.summon_hotkey_customized != previous.prefs.summon_hotkey_customized)
            {
                s.message
            } else {
                None
            };
            let result = reject.map_or_else(|| prefs::save(path, &prefs), Err);
            if let Err(err) = result {
                self.release_unused(self.summon, self.quick)?;
                return Err(err);
            }
            if let Err(err) = self.release_unused(summon, quick) {
                let _ = prefs::save(path, &previous.prefs);
                self.restored = self.configure(previous.prefs.clone(), None, path).ok();
                let _ = self.release_unused(self.summon, self.quick);
                return Err(err);
            }
        }
        self.summon = summon;
        self.quick = quick;
        Ok(Snapshot {
            prefs,
            hotkey_status: s,
            quick_capture_hotkey_status: q,
        })
    }
}
