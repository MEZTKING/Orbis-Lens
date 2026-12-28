/*
 * Follows one window on Windows: where it is on screen, whether it's minimized, and
 * whether something else is in front of it. Used to keep the overlay exactly on top of
 * the game window when only that window is captured.
 *
 * It runs one small PowerShell loop that READS window positions through public Windows
 * functions (DwmGetWindowAttribute, IsIconic, GetForegroundWindow). It never sends
 * anything to the game window.
 *
 * Right-click snaps (DEVLOG #110, only when asked: third argument 1): while a window of the GAME is the active window,
 * it also reads whether the right mouse button is down (GetAsyncKeyState, about every 30 ms) and prints 'rclick' when
 * it goes down. In the PC game right-click is "back", so the app keeps the picture just before the game leaves it.
 * Only that one button is read, only while the game is in front; nothing is sent anywhere.
 *
 *   const t = track(hwnd, ourPid, (state) => …, { dir, rclick })   // state: { gone } | { min } | { x, y, w, h, front } | { rclick } | { failed }
 *   t.stop()
 * x/y/w/h are physical screen pixels; front = a window of the game (or of this app) is the active window.
 * { failed: text } = PowerShell couldn't start or stopped by itself (text = its error output), e.g. blocked by
 * antivirus. The script is written to <dir>/e7-wintrack.ps1 and run with -File (encoded commands that call
 * Windows functions are often blocked); without a dir it falls back to -EncodedCommand.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Runtime.InteropServices;
public class E7W {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int s);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
}
'@
$h = [IntPtr][Int64]$args[0]
$me = [uint32]$args[1]
$rc = ("$($args[2])" -eq '1')
$game = [uint32]0; [void][E7W]::GetWindowThreadProcessId($h, [ref]$game)
$last = ''
$wasDown = $true
while ($true) {
  try { [void][System.Diagnostics.Process]::GetProcessById([int]$me) } catch { break } # the app is gone: stop
  if (-not [E7W]::IsWindow($h)) { [Console]::Out.WriteLine('gone'); [Console]::Out.Flush(); break }
  $gameFront = $false
  if ([E7W]::IsIconic($h)) { $line = 'min' }
  else {
    $r = New-Object E7W+R
    if ([E7W]::DwmGetWindowAttribute($h, 9, [ref]$r, 16) -ne 0) { [void][E7W]::GetWindowRect($h, [ref]$r) }
    $fg = [E7W]::GetForegroundWindow(); $pid2 = [uint32]0; [void][E7W]::GetWindowThreadProcessId($fg, [ref]$pid2)
    $front = if ($fg -eq $h -or $pid2 -eq $me -or ($game -ne 0 -and $pid2 -eq $game)) { 1 } else { 0 }
    $gameFront = ($fg -eq $h -or ($game -ne 0 -and $pid2 -eq $game))
    $line = "$($r.L) $($r.T) $($r.Rt - $r.L) $($r.B - $r.T) $front"
  }
  if ($line -ne $last) { [Console]::Out.WriteLine($line); [Console]::Out.Flush(); $last = $line }
  if ($rc -and $gameFront) {
    # right-click snaps: only the right mouse button, only while the game is in front. With the buttons swapped in
    # Windows (left-handed), the game's right-click is the physical left button: GetAsyncKeyState reads physical buttons.
    $vk = if ([E7W]::GetSystemMetrics(23) -ne 0) { 1 } else { 2 }
    for ($i = 0; $i -lt 10; $i++) {
      $k = [E7W]::GetAsyncKeyState($vk)
      $down = (($k -band 0x8000) -ne 0)
      # (a very short tap between two looks: the "pressed since" bit)
      if (($down -or (($k -band 1) -ne 0)) -and -not $wasDown) {
        # at the moment of the click: still the game in front, and the pointer on the game window
        $fg = [E7W]::GetForegroundWindow(); $pid3 = [uint32]0; [void][E7W]::GetWindowThreadProcessId($fg, [ref]$pid3)
        $p = New-Object E7W+P; [void][E7W]::GetCursorPos([ref]$p)
        $onGame = ($fg -eq $h -or ($game -ne 0 -and $pid3 -eq $game)) -and $p.X -ge $r.L -and $p.X -lt $r.Rt -and $p.Y -ge $r.T -and $p.Y -lt $r.B
        if ($onGame) { [Console]::Out.WriteLine("rclick $([DateTimeOffset]::Now.ToUnixTimeMilliseconds())"); [Console]::Out.Flush() }
      }
      $wasDown = $down
      Start-Sleep -Milliseconds 25
    }
  } else { $wasDown = $true; Start-Sleep -Milliseconds 300 } # (a button already down when the game comes in front is no click)
}
`;

/** Parse a parsed tracker line (exported for tests). */
function parseLine(line) {
  line = line.trim();
  if (line === 'gone') return { gone: true };
  if (line === 'min') return { min: true };
  const rc = /^rclick(?:\s+(\d+))?$/.exec(line);
  if (rc) return rc[1] ? { rclick: true, at: Number(rc[1]) } : { rclick: true };
  const n = line.split(/\s+/).map(Number);
  if (n.length < 5 || n.some((v) => !Number.isFinite(v))) return null;
  return { x: n[0], y: n[1], w: n[2], h: n[3], front: n[4] === 1 };
}

/** PowerShell arguments: run the script from a file when possible (exported for tests). */
function psArgs(hwnd, ourPid, dir, rclick = false) {
  const rc = rclick ? '1' : '0';
  const base = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];
  if (dir) {
    try {
      const file = path.join(dir, 'e7-wintrack.ps1');
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== SCRIPT) fs.writeFileSync(file, SCRIPT, 'utf8');
      return [...base, '-File', file, String(hwnd), String(ourPid), rc];
    } catch (_) { /* fall back below */ }
  }
  const encoded = Buffer.from(`& { ${SCRIPT} } ${hwnd} ${ourPid} ${rc}`, 'utf16le').toString('base64');
  return [...base, '-EncodedCommand', encoded];
}

/** Locate the optional compiled Rust wintrack.exe (packaged resources/bin or dev desktop/bin). */
function exePath(custom) {
  if (custom === false) return null;
  if (typeof custom === 'string') return fs.existsSync(custom) ? custom : null;
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'wintrack.exe') : '',
    path.join(__dirname, 'bin', 'wintrack.exe'),
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return null;
}

function track(hwnd, ourPid, onState, opts = {}) {
  if ((process.platform !== 'win32' && !opts.spawn && !opts.force) || !hwnd) return { stop() {} };
  const run = opts.spawn || spawn;
  const nativeExe = opts.exe !== undefined ? exePath(opts.exe) : opts.spawn ? null : exePath();
  let buf = '';
  let err = '';
  let stopped = false;
  let proc = null;

  const fail = (text) => {
    if (stopped) return;
    stopped = true;
    onState({ failed: String(text || 'the window tracker stopped').replace(/\s+/g, ' ').trim().slice(0, 400) });
  };

  const attach = (child, label, onFallback) => {
    proc = child;
    let fellBack = false;
    if (child.stderr) child.stderr.on('data', (d) => (err = (err + d.toString()).slice(-2000)));
    child.on('exit', (code) => {
      if (fellBack) return;
      if (onFallback && !stopped && code !== 0 && !buf) {
        fellBack = true;
        return onFallback();
      }
      fail(`${label} stopped (exit ${code})${err ? `: ${err}` : ''}`);
    });
    child.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const s = parseLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (s && !stopped) onState(s);
      }
    });
    child.on('error', (e) => {
      if (fellBack) return;
      if (onFallback && !stopped) {
        fellBack = true;
        return onFallback();
      }
      fail(`${label} could not start: ${e.message}`);
    });
  };

  const startPs = () => {
    buf = '';
    err = '';
    try {
      const ps = run('powershell.exe', psArgs(hwnd, ourPid, opts.dir, opts.rclick), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      attach(ps, 'PowerShell', null);
    } catch (e) {
      setImmediate(() => fail(`PowerShell could not start: ${e.message}`)); // after the caller has kept the handle
    }
  };

  if (nativeExe) {
    try {
      const child = run(nativeExe, [String(hwnd), String(ourPid), opts.rclick ? '1' : '0'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      attach(child, 'wintrack', startPs);
    } catch (_) {
      startPs();
    }
  } else {
    startPs();
  }

  return {
    stop() {
      stopped = true;
      try {
        if (proc) proc.kill();
      } catch (_) { /* already gone */ }
    },
  };
}

/** desktopCapturer window ids look like "window:<HWND>:0" on Windows. */
const hwndOf = (sourceId) => {
  const m = /^window:(\d+):/.exec(String(sourceId || ''));
  return m ? m[1] : null;
};

module.exports = { track, parseLine, hwndOf, psArgs, exePath, SCRIPT };
