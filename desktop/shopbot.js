/*
 * Secret Shop refresher, desktop side (DEVLOG #144; the owner's decision of 2026-12-15, see CLAUDE.md).
 *
 * Orbis Lens' own code still sends nothing to the game. This file fetches, starts and stops a SEPARATE program: the
 * engine of "E7 Secret Shop Refresh" (Blue Natto, GPL-3.0), exactly the release named in js/shopbot.js (ENGINE):
 *   install()  downloads that release's zip from its GitHub page, compares its SHA-256 with the pinned one (anything
 *              else is deleted, nothing is unpacked), unpacks it to <userData>/shop/engine-<version> and asks the
 *              engine what it can do ("--verify").
 *   start(settings, { dryRun })  runs  <engine>\runtime\E7ADBShopRefresh.exe --background-session …  The game runs as
 *              administrator on Steam and STOVE, and Windows lets only an administrator program click in it, so the
 *              engine is started through Windows' own "run as administrator" question (each time). A small
 *              PowerShell script (WRAPPER below) runs it, copies every line it prints to <userData>/shop/run.log and
 *              tells it to stop when the file <userData>/shop/stop appears; this app reads the log.
 *   stop()     the Stop button: the stop file (the engine also has its own stop key, Esc by default).
 *   status()   { supported, installed, verified, version, folder, installing, run, last, error }
 * The counters are the engine's reports (js/shopbot.js reduce); nothing here counts or clicks.
 *
 * Tests (and only they) pass `test`: { engine, args, dir } runs that program directly instead of the engine (no
 * administrator question); { pwsh } runs the same WRAPPER with that PowerShell; { url, sha256, bytes, exe } for install.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

// Windows PowerShell 5.1 and later. One argument: the job file { engine, dir, arguments, log, stop, grace? }.
const WRAPPER = `param([Parameter(Mandatory = $true)][string]$Job)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$j = [System.IO.File]::ReadAllText($Job, $utf8) | ConvertFrom-Json
function Say([string]$line) { [System.IO.File]::AppendAllText($j.log, $line + "\`n", $utf8) }
try {
  Say 'E7LENS_WRAPPER_STARTED'
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $j.engine
  $psi.Arguments = $j.arguments
  $psi.WorkingDirectory = $j.dir
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = $utf8
  $psi.StandardErrorEncoding = $utf8
  $p = [System.Diagnostics.Process]::Start($psi)
  Say ('E7LENS_ENGINE_PID ' + $p.Id)
  $err = $p.StandardError.ReadToEndAsync()
  $task = $p.StandardOutput.ReadLineAsync()
  $stopAt = $null
  $killed = $false
  $grace = 20
  if ($j.grace) { $grace = [double]$j.grace }
  while ($true) {
    if ($task.Wait(250)) {
      $line = $task.Result
      if ($null -eq $line) { break }
      Say $line
      $task = $p.StandardOutput.ReadLineAsync()
    }
    if (($null -eq $stopAt) -and (Test-Path -LiteralPath $j.stop)) {
      $stopAt = Get-Date
      Say 'E7LENS_STOP_SENT'
      try { $p.StandardInput.WriteLine('STOP'); $p.StandardInput.Flush() } catch { }
    }
    if (($null -ne $stopAt) -and (-not $killed) -and (((Get-Date) - $stopAt).TotalSeconds -gt $grace)) {
      # it did not stop by itself: close its input (it takes that as "stop" too), then end it with everything it started
      $killed = $true
      Say 'E7LENS_STOP_FORCED'
      try { $p.StandardInput.Close() } catch { }
      try { & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $p.Id /T /F | Out-Null } catch { }
      try { if (-not $p.HasExited) { $p.Kill() } } catch { }
    }
  }
  $p.WaitForExit()
  $text = ''
  try { if ($err.Wait(3000)) { $text = $err.Result } } catch { }
  if ($text) {
    $n = 0
    foreach ($l in ($text -split "\`r?\`n")) {
      if ($l.Trim() -and ($n -lt 30)) { Say ('E7LENS_STDERR ' + $l.Trim()); $n++ }
    }
  }
  Say ('E7LENS_EXIT ' + $p.ExitCode)
} catch {
  Say ('E7LENS_ERROR ' + (($_.Exception.Message) -replace "\`r?\`n", ' '))
  Say 'E7LENS_EXIT -1'
}
`;

const psQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const b64 = (text) => Buffer.from(text, 'utf16le').toString('base64');
/** Windows' own PowerShell by its full path (never whatever "powershell" on the PATH is: this ends up as administrator). */
function systemPowerShell(env = process.env) {
  return path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}
/** Arguments for the (normal) PowerShell that asks Windows to run the wrapper as administrator. */
function elevatedArgs(ps1, job, env = process.env) {
  const inner = `& ${psQuote(ps1)} -Job ${psQuote(job)}`;
  const outer =
    `$ErrorActionPreference = 'Stop'; try { Start-Process -FilePath ${psQuote(systemPowerShell(env))} -Verb RunAs -WindowStyle Hidden ` +
    `-ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${b64(inner)}' } ` +
    `catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`;
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64(outer)];
}

function create({ dir, logic: SB, platform = process.platform, env = process.env, test = null, fetchImpl = (typeof fetch === 'function' ? fetch : null), onChange = () => {}, now = () => Date.now() }) {
  const E = { ...SB.ENGINE, ...(test && test.url ? { url: test.url, sha256: test.sha256, bytes: test.bytes || 0 } : {}), ...(test && test.exe ? { exe: test.exe } : {}) };
  const engineDir = path.join(dir, `engine-${E.version}`);
  const exe = path.join(engineDir, ...E.exe);
  const marker = path.join(engineDir, 'orbis-lens.json');
  const files = { log: path.join(dir, 'run.log'), stop: path.join(dir, 'stop'), job: path.join(dir, 'job.json'), ps1: path.join(dir, 'run-engine.ps1'), last: path.join(dir, 'last-run.json'), zip: path.join(dir, 'download.zip.part') };
  const direct = !!(test && test.engine);
  const supported = platform === 'win32' || direct || !!(test && test.pwsh);

  let installing = null; // { phase: 'download' | 'check' | 'unpack' | 'verify', got, total }
  let error = '';
  let run = null; // the run going on (js/shopbot.js state)
  let last = null; // the last finished run
  let child = null;
  let tail = null;
  let disposed = false;
  try {
    last = JSON.parse(fs.readFileSync(files.last, 'utf8'));
  } catch (_) { /* none yet */ }
  // The app ended in the middle of a run last time (a crash): the engine may still be going. Tell it to stop, and
  // give it a moment before a new run may begin.
  let settleUntil = 0;
  try {
    const text = fs.readFileSync(files.log, 'utf8');
    if (text.trim() && !/^E7LENS_EXIT /m.test(text)) {
      fs.writeFileSync(files.stop, '1');
      settleUntil = now() + 6000;
    }
  } catch (_) { /* no log: nothing was running */ }

  const readMarker = () => {
    try {
      return JSON.parse(fs.readFileSync(marker, 'utf8'));
    } catch (_) {
      return null;
    }
  };
  const installed = () => direct || (fs.existsSync(exe) && !!readMarker());
  function status() {
    const m = direct ? { verified: true } : readMarker();
    return { supported, installed: installed(), verified: !!(m && m.verified), missing: (m && m.missing) || [], version: E.version, folder: engineDir, installing: installing ? { ...installing } : null, run: run ? { ...run } : null, last: last ? { ...last } : null, error };
  }
  let pending = null;
  const changed = () => {
    if (disposed || pending) return;
    pending = setTimeout(() => {
      pending = null;
      if (!disposed) onChange(status());
    }, 60);
  };

  // ------------------------------------------------------------------------------------------------ install
  const rm = (p) => {
    try {
      fs.rmSync(p, { recursive: true, force: true });
    } catch (_) { /* gone or busy: the next try reports it */ }
  };
  const runTool = (file, args, opts = {}) =>
    new Promise((resolve) => {
      let out = '';
      let done = false;
      const finish = (r) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };
      let c;
      try {
        c = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
      } catch (e) {
        return resolve({ code: -1, out: String(e.message) });
      }
      const timer = setTimeout(() => {
        try {
          c.kill();
        } catch (_) { /* already gone */ }
        finish({ code: -1, out: out + '\n(timed out)' });
      }, opts.timeoutMs || 180000);
      c.stdout.on('data', (d) => { out = (out + d).slice(-8000); });
      c.stderr.on('data', (d) => { out = (out + d).slice(-8000); });
      c.on('error', (e) => finish({ code: -1, out: out + String(e.message) }));
      c.on('close', (code) => finish({ code, out }));
    });

  async function download() {
    if (!fetchImpl) throw new Error('This app cannot download here.');
    const res = await fetchImpl(E.url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`The download did not start (answer ${res.status}).`);
    const total = Number(res.headers.get('content-length')) || E.bytes || 0;
    installing = { phase: 'download', got: 0, total };
    changed();
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(files.zip);
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        hash.update(buf);
        if (!out.write(buf)) await new Promise((r) => out.once('drain', r));
        installing.got += buf.length;
        if (E.bytes && installing.got > E.bytes * 1.05 + 1024) throw new Error('The download is bigger than the published release. Stopped.');
        changed();
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    return { sha256: hash.digest('hex'), bytes: installing.got };
  }
  async function unpack(tmp) {
    fs.mkdirSync(tmp, { recursive: true });
    const tar = platform === 'win32' ? path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    let r = platform === 'win32' || !(test && test.unzip) ? await runTool(tar, ['-xf', files.zip, '-C', tmp]) : await runTool(test.unzip, ['-q', files.zip, '-d', tmp]);
    if (r.code !== 0 && platform === 'win32') {
      rm(tmp);
      r = await runTool(systemPowerShell(env), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `Expand-Archive -LiteralPath ${psQuote(files.zip)} -DestinationPath ${psQuote(tmp)} -Force`]);
    }
    if (r.code !== 0) throw new Error('The download could not be unpacked. ' + r.out.trim().split(/\r?\n/).slice(-1)[0]);
  }
  /** Ask the engine what it can do (needs no administrator, touches nothing). */
  async function verify(folder = engineDir) {
    if (platform !== 'win32') return { ok: true, missing: [], skipped: true };
    const r = await runTool(path.join(folder, ...E.exe), ['--verify'], { cwd: path.join(folder, ...E.exe.slice(0, -1)), timeoutMs: 60000 });
    const c = SB.capabilities(r.out);
    return { ok: c.ok, missing: c.missing, text: r.out.trim().slice(-300) };
  }
  async function install() {
    if (installing || run) return status();
    if (!supported) throw new Error('The Secret Shop refresher works in the Windows desktop app only.');
    error = '';
    installing = { phase: 'download', got: 0, total: E.bytes || 0 };
    changed();
    const tmp = engineDir + '.new';
    try {
      fs.mkdirSync(dir, { recursive: true });
      rm(files.zip);
      rm(tmp);
      const got = await download();
      installing.phase = 'check';
      changed();
      if (got.sha256 !== E.sha256) throw new Error('The download is not the published release (its fingerprint is different). It was deleted; nothing was installed.');
      installing.phase = 'unpack';
      changed();
      await unpack(tmp);
      if (!fs.existsSync(path.join(tmp, ...E.exe))) throw new Error('The engine is not in the download. Nothing was installed.');
      installing.phase = 'verify';
      changed();
      const v = await verify(tmp);
      fs.writeFileSync(path.join(tmp, 'orbis-lens.json'), JSON.stringify({ version: E.version, sha256: E.sha256, at: new Date(now()).toISOString(), verified: v.ok, missing: v.missing }));
      rm(engineDir);
      fs.renameSync(tmp, engineDir);
      if (!v.ok) error = 'The engine was installed but did not answer as expected' + (v.missing.length ? ` (missing: ${v.missing.join(', ')})` : '') + '. It will not be started.';
    } catch (e) {
      error = e.message;
      rm(tmp);
    } finally {
      rm(files.zip);
      installing = null;
      changed();
    }
    return status();
  }
  function remove() {
    if (run || installing) return status();
    rm(engineDir);
    error = '';
    changed();
    return status();
  }

  // ------------------------------------------------------------------------------------------------ run
  function feed(line) {
    if (!run) return;
    const ev = typeof line === 'string' ? SB.parseLine(line) : line;
    run = SB.reduce(run, ev, now());
    if (run.phase === 'done') finish();
    changed();
  }
  function finish() {
    if (tail) clearInterval(tail.timer);
    tail = null;
    child = null;
    last = run;
    run = null;
    rm(files.stop);
    try {
      fs.writeFileSync(files.last, JSON.stringify(last));
    } catch (_) { /* the page still gets it while the app runs */ }
  }
  /** Lines appended to the log since the last look (the last, unfinished line waits for its end). */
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
      feed(l);
      if (!tail) return; // the run ended with that line
    }
  }
  function startTail(launcher) {
    tail = { at: 0, rest: '', seen: false, launcherExit: null, launcherAt: null, startedAt: now(), timer: null };
    tail.timer = setInterval(() => {
      readLog();
      if (!tail || tail.seen) return;
      // nothing written yet: the administrator question is open, was declined, or the script could not start
      if (tail.launcherExit !== null && tail.launcherExit !== 0) {
        feed({ type: 'error', reason: /cancel|abgebrochen|annul/i.test(tail.launcherText || '') ? 'You answered No to Windows\' administrator question. Nothing was started.' : 'Windows did not start the engine as administrator. ' + String(tail.launcherText || '').trim().split(/\r?\n/)[0] });
        feed({ type: 'exit', code: -1 });
      } else if (tail.launcherExit === 0 && now() - tail.launcherAt > 30000) {
        feed({ type: 'error', reason: 'The engine was started but reported nothing for 30 seconds. Windows may be blocking PowerShell scripts on this PC.' });
        feed({ type: 'exit', code: -1 });
      }
    }, 250);
    let text = '';
    launcher.stdout.on('data', (d) => { text = (text + d).slice(-2000); });
    launcher.stderr.on('data', (d) => { text = (text + d).slice(-2000); });
    const ended = (code) => {
      if (!tail || tail.launcherExit !== null) return;
      tail.launcherExit = code === null ? -1 : code;
      tail.launcherAt = now();
      tail.launcherText = text;
    };
    launcher.on('error', (e) => { text += String(e.message); ended(-1); });
    launcher.on('close', ended);
  }
  function start(settings, { dryRun = false } = {}) {
    if (run) throw new Error('A run is already going on.');
    if (installing) throw new Error('The engine is still being installed.');
    if (!supported) throw new Error('The Secret Shop refresher works in the Windows desktop app only.');
    const st = status();
    if (now() < settleUntil) throw new Error('The last run was cut off and is being stopped. Try again in a few seconds.');
    if (!st.installed) throw new Error('Download the engine first.');
    if (!st.verified) throw new Error('This engine did not answer as expected and is not started. Download it again.');
    const args = SB.args(settings, { dryRun }); // throws on a wrong setting: nothing is started
    error = '';
    run = SB.start(settings, { dryRun, now: now() });
    fs.mkdirSync(dir, { recursive: true });
    rm(files.stop);
    rm(files.log);
    if (direct) {
      // tests: the stand-in engine, straight
      child = spawn(test.engine, [...(test.args || []), ...args], { cwd: test.dir || dir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let rest = '';
      child.stdout.on('data', (d) => {
        const lines = (rest + d).split('\n');
        rest = lines.pop();
        for (const l of lines) feed(l);
      });
      child.stderr.on('data', () => {});
      child.on('error', (e) => { feed({ type: 'error', reason: e.message }); feed({ type: 'exit', code: -1 }); });
      child.on('close', (code) => { if (rest.trim()) feed(rest); feed({ type: 'exit', code: code === null ? -1 : code }); });
    } else {
      const engine = test && test.pwsh ? test.wrapped.engine : exe;
      const job = { engine, dir: test && test.pwsh ? test.wrapped.dir : path.dirname(exe), arguments: SB.commandLine([...((test && test.pwsh && test.wrapped.args) || []), ...args]), log: files.log, stop: files.stop, ...(test && test.grace ? { grace: test.grace } : {}) };
      fs.writeFileSync(files.job, JSON.stringify(job), 'utf8');
      if (!fs.existsSync(files.ps1) || fs.readFileSync(files.ps1, 'utf8') !== WRAPPER) fs.writeFileSync(files.ps1, WRAPPER, 'utf8');
      const launcher = test && test.pwsh
        ? spawn(test.pwsh, ['-NoProfile', '-NonInteractive', '-File', files.ps1, '-Job', files.job], { stdio: ['ignore', 'pipe', 'pipe'] })
        : spawn(systemPowerShell(env), elevatedArgs(files.ps1, files.job, env), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      startTail(launcher);
    }
    changed();
    return status();
  }
  function stop() {
    if (!run) return status();
    run = SB.reduce(run, { type: 'asked-stop' }, now());
    if (direct) {
      try {
        child.stdin.write('STOP\n');
      } catch (_) { /* it is ending already */ }
    } else {
      try {
        fs.writeFileSync(files.stop, '1');
      } catch (_) { /* the engine's own stop key still works */ }
    }
    changed();
    return status();
  }
  /** The app is closing: nothing may go on clicking unattended. */
  function dispose() {
    if (run) stop();
    disposed = true;
    if (pending) clearTimeout(pending);
    if (tail) clearInterval(tail.timer);
  }

  return { status, install, remove, start, stop, dispose, verify, files, engineDir };
}

module.exports = { create, WRAPPER, elevatedArgs, systemPowerShell, psQuote };
