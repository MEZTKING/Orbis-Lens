/*
 * Artena's Idle Forge helper, desktop side (DEVLOG #152; the owner's decision of 2026-12-19, see CLAUDE.md).
 *
 * The clicker. The page (js/forge-app.js) decides every step from what the game watcher read (js/forgebot.js); this
 * file only carries ONE step at a time to the game window and says whether it was done:
 *   start({ stopKey, hwnd, scale })  starts the clicker: a small PowerShell script (CLICKER below), started through
 *                    Windows' "run as administrator" question (the game runs as administrator on Steam / STOVE, and
 *                    Windows lets only an administrator program click in it), once per run.
 *   act({ x, y, button })  -> Promise<{ ok, why }>   one click (left, or right = the game's "back") at a screen pixel.
 *   stop()           ends the clicker (a file it watches); closing the app does the same.
 *   status()         { supported, phase: 'off'|'starting'|'ready', why, since }
 * The pointer moves the way the Secret Shop engine (E7 Secret Shop Refresh, e7_native_mouse.py) moves it: an eased
 * glide of 0.12–0.38 s, a point every 16 ms, the press held 80 ms, checked to have arrived before pressing.
 * Before every click the clicker itself checks, and refuses rather than clicks:
 *   - the game window still exists and is the window in front;
 *   - the place is inside the game window and nothing covers it (the window under that pixel is the game's);
 *   - the pointer is where the clicker left it: if YOU moved the mouse, the run ends at once;
 * and it ends the run when the stop key is pressed (also during a glide).
 * Commands: <dir>/cmd.jsonl (one JSON line per step); answers: <dir>/run.log (E7FORGE_READY, E7FORGE_DONE {json},
 * E7FORGE_END {json}). Tests pass `test`: { helper: [program, ...args] } runs a stand-in instead of PowerShell,
 * { pwsh } runs the same CLICKER with that PowerShell (it needs Windows to click).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { elevatedArgs, systemPowerShell } = require('./shopbot');

const CLICKER = `param([Parameter(Mandatory = $true)][string]$Job)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$j = [System.IO.File]::ReadAllText($Job, $utf8) | ConvertFrom-Json
function Say([string]$line) { [System.IO.File]::AppendAllText($j.log, $line + "\`n", $utf8) }
function Json($o) { return ($o | ConvertTo-Json -Compress) }
try {
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Threading;
public class E7Forge {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct IN { public uint type; public MI mi; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, IN[] i, int size);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  public static int StopKey = 0x1B;
  public static string Why = "";
  public static void Physical() { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { } }
  public static bool KeyDown() { return (GetAsyncKeyState(StopKey) & 0x8000) != 0; }
  public static IntPtr Root(IntPtr h) { return GetAncestor(h, 2); }
  public static bool Front(IntPtr game) { return Root(GetForegroundWindow()) == game; }
  public static bool Free(IntPtr game, int x, int y) { P p; p.X = x; p.Y = y; return Root(WindowFromPoint(p)) == game; }
  static bool Send(uint flags, int dx, int dy) {
    IN[] a = new IN[1]; a[0].type = 0; a[0].mi.dx = dx; a[0].mi.dy = dy; a[0].mi.flags = flags;
    return SendInput(1, a, Marshal.SizeOf(typeof(IN))) == 1;
  }
  // the Secret Shop engine's glide: smootherstep easing, 0.12-0.38 s by distance at the game's size, a point per 16 ms
  public static bool Glide(IntPtr game, int x, int y, double scale) {
    P c; GetCursorPos(out c);
    int L = GetSystemMetrics(76), T = GetSystemMetrics(77), W = GetSystemMetrics(78), H = GetSystemMetrics(79);
    if (W < 2 || H < 2 || x < L || y < T || x >= L + W || y >= T + H) { Why = "the place is outside the screen"; return false; }
    double d = Math.Sqrt((double)(x - c.X) * (x - c.X) + (double)(y - c.Y) * (y - c.Y)) / Math.Max(scale, 0.1);
    if (d >= 2) {
      double dur = Math.Min(0.38, Math.Max(0.12, d / 3500));
      int steps = (int)Math.Ceiling(dur / 0.016);
      DateTime t0 = DateTime.UtcNow;
      for (int i = 1; i <= steps; i++) {
        double t = (double)i / steps, e = t * t * t * (10 + t * (-15 + 6 * t));
        int px = (int)Math.Round(c.X + (x - c.X) * e), py = (int)Math.Round(c.Y + (y - c.Y) * e);
        int wait = (int)(dur * t * 1000 - (DateTime.UtcNow - t0).TotalMilliseconds);
        if (wait > 0) Thread.Sleep(wait);
        if (KeyDown()) { Why = "stop key"; return false; }
        if (!Front(game)) { Why = "paused: the game is not the window in front"; return false; }
        if (!Send(0xC001, (int)Math.Round((px - L) * 65535.0 / (W - 1)), (int)Math.Round((py - T) * 65535.0 / (H - 1)))) { Why = "Windows did not accept the pointer movement"; return false; }
      }
    }
    Thread.Sleep(50);
    P now; GetCursorPos(out now);
    if (Math.Abs(now.X - x) > 3 || Math.Abs(now.Y - y) > 3) {
      SetCursorPos(x, y); Thread.Sleep(50); GetCursorPos(out now);
      if (Math.Abs(now.X - x) > 3 || Math.Abs(now.Y - y) > 3) { Why = "Windows did not put the pointer on the place"; return false; }
    }
    return true;
  }
  public static bool Press(bool right) {
    uint down = right ? 0x0008u : 0x0002u, up = right ? 0x0010u : 0x0004u;
    if (!Send(down, 0, 0)) { Why = "Windows did not accept the press"; return false; }
    Thread.Sleep(80);
    if (!Send(up, 0, 0) && !Send(up, 0, 0)) { Why = "Windows did not accept the release"; return false; }
    return true;
  }
}
'@
  [E7Forge]::Physical()
  [E7Forge]::StopKey = [int]$j.vk
  $game = [IntPtr][long]$j.hwnd
  $scale = [double]$j.scale
  $at = 0
  $rest = ''
  $last = $null
  Say 'E7FORGE_READY'
  $end = $null
  while ($null -eq $end) {
    if (Test-Path -LiteralPath $j.stop) { $end = 'stopped in Orbis Lens'; break }
    if ([E7Forge]::KeyDown()) { $end = 'stopped with the stop key'; break }
    if (-not [E7Forge]::IsWindow($game)) { $end = 'the game window closed'; break }
    $text = ''
    if (Test-Path -LiteralPath $j.cmd) {
      $fs = [System.IO.File]::Open($j.cmd, 'Open', 'Read', 'ReadWrite')
      try {
        if ($fs.Length -gt $at) {
          $buf = New-Object byte[] ($fs.Length - $at)
          [void]$fs.Seek($at, 'Begin'); $n = $fs.Read($buf, 0, $buf.Length); $at += $n
          $text = $utf8.GetString($buf, 0, $n)
        }
      } finally { $fs.Close() }
    }
    if ($text) {
      $lines = ($rest + $text) -split "\`n"
      $rest = $lines[-1]
      for ($i = 0; $i -lt $lines.Length - 1; $i++) {
        $l = $lines[$i]
        if (-not $l.Trim()) { continue }
        $c = $l | ConvertFrom-Json
        $ok = $false; $why = ''
        $p = New-Object E7Forge+P
        [void][E7Forge]::GetCursorPos([ref]$p)
        if ($null -ne $last -and ([Math]::Abs($p.X - $last[0]) -gt 30 -or [Math]::Abs($p.Y - $last[1]) -gt 30)) { $end = 'you moved the mouse'; $why = $end }
        elseif ([E7Forge]::IsIconic($game)) { $why = 'paused: the game is minimised' }
        elseif (-not [E7Forge]::Front($game)) { $why = 'paused: the game is not the window in front' }
        elseif (-not [E7Forge]::Free($game, [int]$c.x, [int]$c.y)) { $why = 'paused: something covers the game there' }
        elseif (-not [E7Forge]::Glide($game, [int]$c.x, [int]$c.y, $scale)) { $why = [E7Forge]::Why }
        elseif (-not [E7Forge]::Free($game, [int]$c.x, [int]$c.y)) { $why = 'paused: something covers the game there' }
        elseif (-not [E7Forge]::Press($c.button -eq 'right')) { $why = [E7Forge]::Why }
        else { $ok = $true; $last = @([int]$c.x, [int]$c.y) }
        if ($why -eq 'stop key') { $end = 'stopped with the stop key' }
        Say ('E7FORGE_DONE ' + (Json @{ id = $c.id; ok = $ok; why = $why }))
        if ($null -ne $end) { break }
      }
    }
    Start-Sleep -Milliseconds 30
  }
  Say ('E7FORGE_END ' + (Json @{ why = $end }))
} catch {
  Say ('E7FORGE_END ' + (Json @{ why = ('the clicker failed: ' + (($_.Exception.Message) -replace "\`r?\`n", ' ')) }))
}
`;

/** The stop key's Windows key code: Esc, A–Z, 0–9. */
function vkOf(key) {
  const k = String(key || 'esc').toLowerCase();
  if (k === 'esc') return 0x1b;
  if (/^[a-z]$/.test(k)) return k.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(k)) return k.charCodeAt(0);
  throw new Error('Stop key: Esc, or one letter or number.');
}

function create({ dir, platform = process.platform, env = process.env, test = null, onChange = () => {}, now = () => Date.now() }) {
  const files = { log: path.join(dir, 'run.log'), cmd: path.join(dir, 'cmd.jsonl'), stop: path.join(dir, 'stop'), job: path.join(dir, 'job.json'), ps1: path.join(dir, 'forge-clicker.ps1') };
  const supported = platform === 'win32' || !!(test && (test.helper || test.pwsh));
  let phase = 'off';
  let why = '';
  let since = 0;
  let tail = null;
  let id = 0;
  const waiting = new Map(); // id -> { resolve, timer }
  let disposed = false;
  const rm = (p) => {
    try {
      fs.rmSync(p, { force: true });
    } catch (_) { /* busy: the next start tries again */ }
  };
  const status = () => ({ supported, phase, why, since });
  const changed = () => !disposed && onChange(status());

  function end(reason) {
    if (phase === 'off') return;
    phase = 'off';
    why = reason || why;
    if (tail) clearInterval(tail.timer);
    tail = null;
    for (const [, w] of waiting) {
      clearTimeout(w.timer);
      w.resolve({ ok: false, why: why || 'the clicker ended' });
    }
    waiting.clear();
    changed();
  }
  function feed(line) {
    const m = String(line).match(/^(E7FORGE_\w+)\s*(.*)$/);
    if (!m) return;
    let data = {};
    try {
      data = m[2] ? JSON.parse(m[2]) : {};
    } catch (_) { /* a line without data */ }
    if (m[1] === 'E7FORGE_READY' && phase === 'starting') {
      phase = 'ready';
      changed();
    } else if (m[1] === 'E7FORGE_DONE') {
      const w = waiting.get(data.id);
      if (w) {
        clearTimeout(w.timer);
        waiting.delete(data.id);
        w.resolve({ ok: !!data.ok, why: String(data.why || '') });
      }
    } else if (m[1] === 'E7FORGE_END') end(String(data.why || 'the clicker ended'));
  }
  function readLog() {
    if (!tail) return;
    let size = 0;
    try {
      size = fs.statSync(files.log).size;
    } catch (_) {
      return;
    }
    if (size <= tail.at) return;
    const fd = fs.openSync(files.log, 'r');
    try {
      const buf = Buffer.alloc(size - tail.at);
      fs.readSync(fd, buf, 0, buf.length, tail.at);
      tail.at = size;
      tail.rest += buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
    const lines = tail.rest.split('\n');
    tail.rest = lines.pop();
    for (const l of lines) {
      if (l.trim()) tail.seen = true;
      feed(l.trim());
      if (!tail) return;
    }
  }

  function start({ stopKey = 'esc', hwnd, scale = 1 } = {}) {
    if (!supported) throw new Error('The forge helper works in the Windows desktop app only.');
    if (phase !== 'off') throw new Error('The clicker is already running.');
    if (!hwnd) throw new Error('Pick the game window first (Overlay → Pick the game window…): the helper clicks only in that window.');
    const vk = vkOf(stopKey);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of [files.stop, files.log, files.cmd]) rm(f);
    fs.writeFileSync(files.cmd, '');
    fs.writeFileSync(files.job, JSON.stringify({ hwnd: String(hwnd), vk, scale: Number(scale) || 1, cmd: files.cmd, log: files.log, stop: files.stop }), 'utf8');
    phase = 'starting';
    why = '';
    since = now();
    id = 0;
    let launcher;
    if (test && test.helper) launcher = spawn(test.helper[0], [...test.helper.slice(1), files.job], { stdio: ['ignore', 'pipe', 'pipe'] });
    else {
      if (!fs.existsSync(files.ps1) || fs.readFileSync(files.ps1, 'utf8') !== CLICKER) fs.writeFileSync(files.ps1, CLICKER, 'utf8');
      launcher = test && test.pwsh
        ? spawn(test.pwsh, ['-NoProfile', '-NonInteractive', '-File', files.ps1, '-Job', files.job], { stdio: ['ignore', 'pipe', 'pipe'] })
        : spawn(systemPowerShell(env), elevatedArgs(files.ps1, files.job, env), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    }
    const t = { at: 0, rest: '', seen: false, timer: null, exit: null, exitAt: 0, text: '' };
    tail = t;
    t.timer = setInterval(() => {
      readLog();
      if (tail !== t || t.seen) return;
      // nothing written yet: the administrator question is open, was declined, or the script could not start
      if (t.exit !== null && t.exit !== 0 && !(test && test.helper)) end(/cancel|abgebrochen|annul/i.test(t.text) ? 'You answered No to Windows\' administrator question. Nothing was started.' : 'Windows did not start the clicker as administrator. ' + t.text.trim().split(/\r?\n/)[0]);
      else if (t.exit !== null && now() - t.exitAt > 30000) end('The clicker was started but reported nothing for 30 seconds. Windows may be blocking PowerShell scripts on this PC.');
    }, 100);
    launcher.stdout.on('data', (d) => { t.text = (t.text + d).slice(-2000); });
    launcher.stderr.on('data', (d) => { t.text = (t.text + d).slice(-2000); });
    const exited = (code) => {
      if (t.exit !== null) return;
      t.exit = code === null ? -1 : code;
      t.exitAt = now();
    };
    launcher.on('error', (e) => { t.text += String(e.message); exited(-1); });
    launcher.on('close', exited);
    changed();
    return status();
  }

  /** One click at a screen pixel; the answer comes from the clicker (or "not answered" after 10 s). */
  function act({ x, y, button = 'left' } = {}) {
    if (phase !== 'ready') return Promise.resolve({ ok: false, why: phase === 'starting' ? 'the clicker is still starting' : why || 'the clicker is not running' });
    if (!Number.isInteger(x) || !Number.isInteger(y) || !['left', 'right'].includes(button)) return Promise.resolve({ ok: false, why: 'not a place to click' });
    const n = ++id;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiting.delete(n);
        resolve({ ok: false, why: 'the clicker did not answer' });
      }, 10000);
      waiting.set(n, { resolve, timer });
      fs.appendFileSync(files.cmd, JSON.stringify({ id: n, x, y, button }) + '\n');
    });
  }
  function stop() {
    if (phase === 'off') return status();
    try {
      fs.writeFileSync(files.stop, '1');
    } catch (_) { /* the stop key still works */ }
    // a clicker that never started (the administrator question still open) has nothing to say: end here
    if (phase === 'starting') end('stopped in Orbis Lens');
    return status();
  }
  function dispose() {
    stop();
    disposed = true;
    if (tail) clearInterval(tail.timer);
  }
  return { status, start, act, stop, dispose, files };
}

module.exports = { create, CLICKER, vkOf };
