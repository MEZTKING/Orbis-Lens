//! Native Windows window-position & right-click tracker for Orbis Lens (DEVLOG #157).
//!
//! Drop-in native replacement for the PowerShell + Add-Type loop in `desktop/wintrack.js`.
//! Zero external crates: calls public read-only Win32 functions (`dwmapi.dll`, `user32.dll`,
//! `kernel32.dll`) directly. Never sends input or modifies the game window.
//!
//! Usage: `wintrack.exe <hwnd> <ourPid> <rclick: 0|1>`
//! Stdout lines (exact parity with `desktop/wintrack.js` `parseLine`):
//!   `<x> <y> <w> <h> <front: 0|1>`
//!   `min`
//!   `gone`
//!   `rclick <unix_epoch_ms>`

#[derive(Debug, PartialEq, Eq)]
struct Args {
    hwnd: isize,
    our_pid: u32,
    rclick: bool,
}

fn parse_args<I: Iterator<Item = String>>(mut it: I) -> Option<Args> {
    let _bin = it.next();
    let hwnd: isize = it.next()?.trim().parse().ok()?;
    let our_pid: u32 = it.next()?.trim().parse().ok()?;
    let rclick = it.next().map(|s| s.trim() == "1").unwrap_or(false);
    if hwnd == 0 {
        return None;
    }
    Some(Args {
        hwnd,
        our_pid,
        rclick,
    })
}

fn format_rect_line(left: i32, top: i32, right: i32, bottom: i32, front: bool) -> String {
    format!(
        "{} {} {} {} {}",
        left,
        top,
        right - left,
        bottom - top,
        if front { 1 } else { 0 }
    )
}

#[cfg(windows)]
mod win {
    use super::{format_rect_line, Args};
    use std::io::{self, Write};
    use std::thread;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const SM_SWAPBUTTON: i32 = 23;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(hwnd: isize, attr: u32, pv: *mut Rect, cb: u32) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
        fn IsWindow(hwnd: isize) -> i32;
        fn IsIconic(hwnd: isize) -> i32;
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
        fn GetAsyncKeyState(vkey: i32) -> i16;
        fn GetSystemMetrics(index: i32) -> i32;
        fn GetCursorPos(pt: *mut Point) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn GetExitCodeProcess(handle: isize, code: *mut u32) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }

    fn pid_alive(pid: u32) -> bool {
        if pid == 0 {
            return true;
        }
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h == 0 {
                return false;
            }
            let mut code: u32 = 0;
            let ok = GetExitCodeProcess(h, &mut code) != 0;
            CloseHandle(h);
            ok && code == STILL_ACTIVE
        }
    }

    fn unix_ms() -> u128 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    }

    pub fn run(args: Args) {
        let mut out = io::BufWriter::new(io::stdout().lock());
        let mut game_pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(args.hwnd, &mut game_pid);
        }
        let mut last = String::new();
        let mut was_down = true;

        loop {
            if !pid_alive(args.our_pid) {
                break;
            }
            if unsafe { IsWindow(args.hwnd) } == 0 {
                let _ = writeln!(out, "gone");
                let _ = out.flush();
                break;
            }

            let mut rect = Rect::default();
            let mut game_front = false;
            let line = if unsafe { IsIconic(args.hwnd) } != 0 {
                "min".to_string()
            } else {
                unsafe {
                    if DwmGetWindowAttribute(
                        args.hwnd,
                        DWMWA_EXTENDED_FRAME_BOUNDS,
                        &mut rect,
                        std::mem::size_of::<Rect>() as u32,
                    ) != 0
                    {
                        GetWindowRect(args.hwnd, &mut rect);
                    }
                    let fg = GetForegroundWindow();
                    let mut pid2: u32 = 0;
                    GetWindowThreadProcessId(fg, &mut pid2);
                    let is_game = fg == args.hwnd || (game_pid != 0 && pid2 == game_pid);
                    let front = is_game || pid2 == args.our_pid;
                    game_front = is_game;
                    format_rect_line(rect.left, rect.top, rect.right, rect.bottom, front)
                }
            };

            if line != last {
                if writeln!(out, "{}", line).is_err() || out.flush().is_err() {
                    break;
                }
                last = line;
            }

            if args.rclick && game_front {
                let vk = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 {
                    1
                } else {
                    2
                };
                for _ in 0..10 {
                    let k = unsafe { GetAsyncKeyState(vk) } as u16;
                    let down = (k & 0x8000) != 0;
                    if (down || (k & 1) != 0) && !was_down {
                        unsafe {
                            let fg = GetForegroundWindow();
                            let mut pid3: u32 = 0;
                            GetWindowThreadProcessId(fg, &mut pid3);
                            let mut pt = Point::default();
                            GetCursorPos(&mut pt);
                            let on_game = (fg == args.hwnd || (game_pid != 0 && pid3 == game_pid))
                                && pt.x >= rect.left
                                && pt.x < rect.right
                                && pt.y >= rect.top
                                && pt.y < rect.bottom;
                            if on_game {
                                if writeln!(out, "rclick {}", unix_ms()).is_err()
                                    || out.flush().is_err()
                                {
                                    return;
                                }
                            }
                        }
                    }
                    was_down = down;
                    thread::sleep(Duration::from_millis(25));
                }
            } else {
                was_down = true;
                thread::sleep(Duration::from_millis(300));
            }
        }
    }
}

fn main() {
    let Some(args) = parse_args(std::env::args()) else {
        eprintln!("Usage: wintrack <hwnd> <ourPid> [rclick:0|1]");
        std::process::exit(2);
    };
    #[cfg(windows)]
    {
        win::run(args);
    }
    #[cfg(not(windows))]
    {
        let _ = args;
        eprintln!("wintrack runs on Windows only.");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cli_args_and_formats_lines() {
        let a = parse_args(
            ["wintrack.exe", "132456", "99", "1"]
                .into_iter()
                .map(String::from),
        )
        .unwrap();
        assert_eq!(
            a,
            Args {
                hwnd: 132456,
                our_pid: 99,
                rclick: true
            }
        );
        assert_eq!(
            parse_args(["wintrack.exe", "0", "99"].into_iter().map(String::from)),
            None
        );
        assert_eq!(
            format_rect_line(100, 50, 1380, 770, true),
            "100 50 1280 720 1"
        );
        assert_eq!(
            format_rect_line(-8, -8, 1928, 1048, false),
            "-8 -8 1936 1056 0"
        );
    }
}
