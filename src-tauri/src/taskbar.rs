//! The taskbar buttons of our overlay windows (docs/HANDOFF.md 4-0as). Our windows are made "not for the taskbar" (the window library asks the shell once, and the tool window style is set), but
//! on Windows 11 the taskbar gave a button to the translation window ("CMR Center") when its owner was taken off (the window that stood over the game only, which is owned by the game while another
//! program is in front, and is not owned when the game or this program is: center.rs `run`), and kept it, although the tool window style was there the whole time. The shell is asked again to take
//! the button off (`ITaskbarList::DeleteTab`): at once when the owner of a window was changed, a few times after it (the taskbar answers a little late: the button came 0.3 s after the change), and
//! now and then for all of our windows. It does nothing for a window that has no button. This runs in a thread of its own: the shell may be slow, and nothing else may wait for it.
use std::ffi::c_void;
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use tauri::AppHandle;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{ITaskbarList, TaskbarList};

static TX: OnceLock<Mutex<Sender<Vec<isize>>>> = OnceLock::new();

/// Asks for the buttons of these windows to be taken off now (and a few times in the next moments). Does not wait.
pub fn poke(hwnds: &[isize]) {
    if let Some(tx) = TX.get() { if let Ok(tx) = tx.lock() { let _ = tx.send(hwnds.to_vec()); } }
}

fn delete_tabs(hwnds: &[isize]) {
    unsafe {
        let Ok(list) = CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_INPROC_SERVER) else { return };
        if list.HrInit().is_err() { return; }
        for h in hwnds { let _ = list.DeleteTab(HWND(*h as *mut c_void)); }
    }
}

/// Starts the thread (once). `targets` gives the windows to look after (their handles) every time.
pub fn start(app: AppHandle, targets: fn(&AppHandle) -> Vec<isize>) {
    let (tx, rx) = channel::<Vec<isize>>();
    if TX.set(Mutex::new(tx)).is_err() { return; }
    let _ = std::thread::Builder::new().name("taskbar".into()).spawn(move || {
        unsafe { let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); }
        loop {
            let mut extra: Vec<isize> = Vec::new();
            let poked = match rx.recv_timeout(Duration::from_secs(1)) {
                Ok(v) => { extra = v; while let Ok(more) = rx.try_recv() { extra.extend(more); } true }
                Err(RecvTimeoutError::Timeout) => false,
                Err(RecvTimeoutError::Disconnected) => return,
            };
            let mut all = targets(&app);
            all.extend(extra);
            all.sort_unstable(); all.dedup();
            delete_tabs(&all);
            if poked {
                // (the taskbar adds a button a moment after the change: asked again a few times)
                for wait in [100u64, 150, 200] {
                    std::thread::sleep(Duration::from_millis(wait));
                    delete_tabs(&all);
                }
            }
        }
    });
}
