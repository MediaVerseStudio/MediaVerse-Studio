//! Library-wide background work (scans of every song, fingerprinting, tag checks) must not get in the way of what the
//! person is doing: playing music, a rip being encoded, the page answering clicks (PC pass, D123).
//!
//! On Windows a thread can enter *background mode*: the system lowers its processor priority, its disk priority and its
//! memory priority together, and gives them back when the thread ends. On Linux the thread is made
//! as "nice" as it can be, which gives it the processor only when nothing else wants it. Other platforms do nothing. Failing to enter the
//! mode is harmless (the work just runs at the normal priority).

/// Puts the calling thread into background mode for the rest of its life.
#[cfg(windows)]
pub fn background_thread() -> bool {
    use windows::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_BEGIN,
    };
    // SAFETY: both calls take no pointers; GetCurrentThread returns a pseudo handle that is always valid for this thread.
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN).is_ok() }
}

#[cfg(target_os = "linux")]
pub fn background_thread() -> bool {
    unsafe extern "C" {
        fn setpriority(which: u32, who: u32, priority: i32) -> i32;
    }
    const PRIO_PROCESS: u32 = 0;
    // SAFETY: takes no pointers; on Linux "process 0" is the calling thread alone.
    unsafe { setpriority(PRIO_PROCESS, 0, 19) == 0 }
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn background_thread() -> bool {
    false
}

#[cfg(test)]
mod tests {
    #[test]
    fn entering_background_mode_does_not_disturb_the_thread() {
        // Run on a thread of its own so the test thread keeps its priority. Windows and Linux answer true.
        let ok = std::thread::spawn(|| {
            let entered = super::background_thread();
            let sum: u64 = (0..1000u64).sum();
            (entered, sum)
        })
        .join()
        .unwrap();
        assert_eq!(ok.1, 499_500);
        #[cfg(any(windows, target_os = "linux"))]
        assert!(ok.0, "background mode refused");
    }
}
