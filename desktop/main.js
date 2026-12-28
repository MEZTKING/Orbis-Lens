/*
 * Orbis Lens — desktop app (Electron).
 *
 * Runs the same pages as the website, plus:
 *  - OVERLAY: a transparent, click-through, always-on-top window covering the
 *    display the game is on. It shows overlay.html, which draws what the
 *    modules post (dots, suggestions, speeds) next to the game's own UI.
 *    It is hidden from screen capture, so the readers never read our own text.
 *  - Capture just the GAME WINDOW (picked once; desktop/picker.html), or a whole
 *    display. Pages calling getDisplayMedia() get it automatically, no prompt.
 *    In window mode the overlay follows the game window (wintrack.js, Windows). If that tracker
 *    fails or doesn't answer within 5 s, the overlay is shown over the game's display instead
 *    (lines up exactly with borderless fullscreen), and the reason is in Overlay → Status and
 *    in the "Copy report" text (E7Desktop.overlayStatus()).
 *  - Pop-out windows stay on top of the game.
 * It only READS the screen, except two helpers the owner asked for, and only while a run they started is going:
 * the Secret Shop refresher (a separate engine, shopbot.js) and the Idle Forge helper (forgebot.js).
 *
 *  - In-app updates (updater.js): checks GitHub Releases at start and from the
 *    menu "Check for updates…"; downloads, then restarts on the new version.
 *
 * Shortcuts: Ctrl+Shift+O show/hide overlay · Ctrl+Shift+E show the main window · Ctrl+Shift+S save a game picture
 */
const { app, BrowserWindow, protocol, net, screen, session, desktopCapturer, globalShortcut, Menu, ipcMain, shell, Notification, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const updater = require('./updater');
const wintrack = require('./wintrack');
const recordsLib = require('./records');
const reminderLib = require('./reminder');
const packLib = require('./pack');
const autoBackupLib = require('./autobackup');
const shopLib = require('./shopbot');
const forgeLib = require('./forgebot');
const ariaLib = require('./ariatool');
const pcardLib = require('./profilecard');
const PRELOAD = path.join(__dirname, 'preload.js');
// the app icon (DEVLOG #150; drawn by tools/make-icon.js): the windows' icon where the system does not take the program's own
const ICON = (() => {
  const p = path.join(__dirname, 'build', 'icon.png');
  try { return require('fs').existsSync(p) ? p : undefined; } catch (_) { return undefined; }
})();
// tests only (tests/desktop/overlay-status.js): behave as on Windows, so the window tracker really starts (and,
// off Windows, really fails: no PowerShell), and expose trackGame
const IS_WIN = process.platform === 'win32' || process.env.E7_TEST_WIN === '1';

const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..');
const ORIGIN = 'e7://app';
const CONFIG = () => path.join(app.getPath('userData'), 'config.json');

protocol.registerSchemesAsPrivileged([{ scheme: 'e7', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

let main = null;
let overlay = null;
let vision = null; // the game watcher: hidden window running vision.html (js/vision/hub.js)
let quitting = false;
// capture: null (not chosen yet) | { mode: 'window', id, name } | { mode: 'screen', id, displayId, name }
let config = { displayId: null, overlay: true, zoom: 1.25, overlayZoom: 1.25, capture: null, devCapture: false, rclickSnap: true };
let tracker = null;
let gameState = null; // last tracker state of the game window
// why the overlay is where it is (Overlay menu → status, E7Desktop.overlayStatus(), the diagnostic report)
const ovStatus = { fallback: false, error: '', failedAt: 0, trackingSince: 0, lastStateAt: 0, shownOnce: false };
const TRACK_WAIT_MS = 5000; // no answer from the tracker in this time -> show the overlay over the display
const TRACK_RETRY_MS = 60000; // after a failure, try the tracker again only this often
const clampZoom = (z) => Math.min(2.5, Math.max(0.6, Math.round(z * 100) / 100));

function loadConfig() {
  try {
    config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG(), 'utf8')) };
  } catch (_) { /* first run */ }
}
function saveConfig() {
  try {
    fs.writeFileSync(CONFIG(), JSON.stringify(config, null, 2));
  } catch (_) { /* ignore */ }
}
function gameDisplay() {
  return screen.getAllDisplays().find((d) => d.id === config.displayId) || screen.getPrimaryDisplay();
}

/** Serve the app's own files under e7://app/ (one origin for all windows: shared storage + live channels). */
function serveFiles() {
  protocol.handle('e7', (req) => {
    const url = new URL(req.url);
    let p = decodeURIComponent(url.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT + path.sep) || p.includes('/.git')) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

// ------------------------------------------------------------ what to capture
const ownSourceIds = () => BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId());
const GAME_GUESS = /epic\s*seven|ldplayer|bluestacks|nox\s*player|memu|mumu|google play games|gameloop|msi app player/i;

async function listSources(thumb) {
  const own = new Set(ownSourceIds());
  const list = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: thumb || { width: 0, height: 0 } });
  return list.filter((s) => !own.has(s.id));
}

let picker = null;
let pickerDone = null;
// the picker closed without a choice: it doesn't open by itself again in this session (only from the menu / a page's
// "pick the game window" button). Before, every capture try opened it again, non-stop (DEVLOG #87)
let pickerDeclined = false;
let notFoundAsked = false; // "the game window wasn't found" asked once per session; later tries just fail quietly
/** Ask which window is the game. Resolves with the saved choice, or null if cancelled. auto: asked by itself, not by
 * the user (then not again after a cancel). */
function pickWindow(why, { auto = false } = {}) {
  if (auto && pickerDeclined) return Promise.resolve(null);
  if (picker) {
    picker.focus();
    return new Promise((res) => {
      const prev = pickerDone;
      pickerDone = (c) => {
        prev && prev(c);
        res(c);
      };
    });
  }
  return new Promise((resolve) => {
    picker = new BrowserWindow({ width: 900, height: 680, title: 'Which window is the game?', parent: main || undefined, backgroundColor: '#12131a', autoHideMenuBar: true, webPreferences: { preload: PRELOAD } });
    picker.loadFile(path.join(__dirname, 'picker.html'), why ? { query: { why } } : undefined);
    pickerDone = resolve;
    picker.on('closed', () => {
      picker = null;
      const d = pickerDone;
      pickerDone = null;
      if (d) pickerDeclined = true; // closed without a choice
      d && d(null);
    });
  });
}
ipcMain.handle('e7:sources', async () => {
  const displays = screen.getAllDisplays();
  return (await listSources({ width: 320, height: 180 })).map((s) => ({
    id: s.id,
    name: s.id.startsWith('screen') ? `Screen ${displays.findIndex((d) => String(d.id) === String(s.display_id)) + 1 || ''} ${s.name}`.trim() : s.name,
    kind: s.id.startsWith('screen') ? 'screen' : 'window',
    displayId: s.display_id,
    thumb: s.thumbnail.toDataURL(),
    guess: !s.id.startsWith('screen') && GAME_GUESS.test(s.name),
  }));
});
ipcMain.on('e7:choose', (e, choice) => {
  if (!picker || e.sender !== picker.webContents) return; // only the picker window may choose
  if (choice) {
    setCapture(choice);
    pickerDeclined = false;
    notFoundAsked = false;
  }
  const d = pickerDone;
  pickerDone = null;
  if (picker) picker.close();
  d && d(choice ? config.capture : null);
});
ipcMain.handle('e7:pick', () => pickWindow());

// ---- gear.txt (or the Fribbels optimizer's own autosave) re-imported by itself (DEVLOG #94) -------------------------
// The user picks the file once; it is watched (polled every 3 s: the optimizer rewrites it whole) and every window is
// told when it changed. Only the chosen file is ever read; nothing is written.
const fribbelsAutosave = () => path.join(app.getPath('documents'), 'FribbelsOptimizerSaves', 'autosave.json');
// ---- Aria Importer, the gear exporter (DEVLOG #146; desktop/ariatool.js) --------------------------------------------
// A separate program (it reads what the game sends at login, as the Fribbels scanner does; Orbis Lens' own code never
// does). The app downloads the pinned release and starts it only when the owner presses the button, and reads the
// file it writes to Documents\AriaInventory. E7_ARIA_DOCS (tests only): the Documents folder to use.
let aria = null;
function ariaTool() {
  if (aria) return aria;
  aria = ariaLib.create({
    dir: path.join(app.getPath('userData'), 'aria'),
    tool: require(path.join(ROOT, 'js', 'ariafile.js')).TOOL,
    documents: process.env.E7_ARIA_DOCS || app.getPath('documents'),
    fetchImpl: (url, opts) => net.fetch(url, opts),
    open: (p) => shell.openPath(p),
    onChange: (st) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:aria-changed', st);
    },
  });
  return aria;
}
ipcMain.handle('e7:aria', async (e, req) => {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  const t = ariaTool();
  const op = req && req.op;
  if (op === 'status') return t.status();
  if (op === 'install') return t.install();
  if (op === 'start') return t.start();
  if (op === 'remove') return t.remove();
  if (op === 'page') return shell.openExternal(t.status().tool.page);
  throw new Error('Unknown request.');
});
// ---- Epic7Coach Tool, Windows gear scanner (github.com/Epic7Coach/Epic7CoachTool) -----------------------------------
// Separate closed Windows program (Npcap + automatic built-in Windows fallback + Gear Storage). Pinned by SHA-256 in
// js/coachfile.js; downloaded and started only when the owner presses the button.
let coach = null;
function coachTool() {
  if (coach) return coach;
  coach = ariaLib.create({
    dir: path.join(app.getPath('userData'), 'coach'),
    tool: require(path.join(ROOT, 'js', 'coachfile.js')).TOOL,
    documents: process.env.E7_COACH_DIR || app.getPath('downloads'),
    fetchImpl: (url, opts) => net.fetch(url, opts),
    open: (p) => shell.openPath(p),
    onChange: (st) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:coach-changed', st);
    },
  });
  return coach;
}
ipcMain.handle('e7:coach', async (e, req) => {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  const t = coachTool();
  const op = req && req.op;
  if (op === 'status') return t.status();
  if (op === 'install') return t.install();
  if (op === 'start') return t.start();
  if (op === 'remove') return t.remove();
  if (op === 'page') return shell.openExternal(t.status().tool.page);
  throw new Error('Unknown request.');
});
// ---- the Profile Card program (DEVLOG #154; desktop/profilecard.js) ------------------------------------------------
// E7gear's separate program (it places a card's shapes in the game by itself). The app downloads the pinned official
// ZIP, unpacks it unchanged and starts the program only when the owner presses the button; none of its code is ours.
let pcard = null;
function pcardTool() {
  if (pcard) return pcard;
  const Z = require(path.join(ROOT, 'js', 'profilecard.js'));
  pcard = pcardLib.create({
    dir: path.join(app.getPath('userData'), 'profilecard'),
    tool: Z.TOOL,
    zip: Z,
    fetchImpl: (url, opts) => net.fetch(url, opts),
    open: (p) => shell.openPath(p),
    onChange: (st) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:pcard-changed', st);
    },
  });
  return pcard;
}
ipcMain.handle('e7:pcard', async (e, req) => {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  const t = pcardTool();
  const op = req && req.op;
  if (op === 'status') return t.status();
  if (op === 'install') return t.install();
  if (op === 'start') return t.start();
  if (op === 'cards') return t.cards();
  if (op === 'remove') return t.remove();
  if (op === 'page') return shell.openExternal(t.status().tool.page);
  if (op === 'site') return shell.openExternal(t.status().tool.site);
  throw new Error('Unknown request.');
});
// ---- Epic7 Assist Bot (EAB v1.9.2, pelierze/EAB, GPL-3.0) & E7 Gear Planner (v3.10, MIT) (DEVLOG #156) ------------
// Both are separate Windows programs that send clicks to the game. Orbis Lens only downloads the SHA-256-pinned
// official GitHub ZIP and starts them when the owner ticks the risk notice and clicks Download / Start.
function makeZipTool(slug, key, eventName) {
  let inst = null;
  return () => {
    if (inst) return inst;
    const Z = require(path.join(ROOT, 'js', 'profilecard.js'));
    const E = require(path.join(ROOT, 'js', 'exttools.js'));
    inst = pcardLib.create({
      dir: path.join(app.getPath('userData'), slug),
      tool: E.TOOLS[key],
      zip: Z,
      fetchImpl: (url, opts) => net.fetch(url, opts),
      open: (p) => shell.openPath(p),
      onChange: (st) => {
        for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(eventName, st);
      },
    });
    return inst;
  };
}
const eabTool = makeZipTool('eab', 'eab', 'e7:eab-changed');
const plannerTool = makeZipTool('gearplanner', 'gearPlanner', 'e7:planner-changed');
for (const [channel, getTool] of [['e7:eab', eabTool], ['e7:planner', plannerTool]]) {
  ipcMain.handle(channel, async (e, req) => {
    const url = e.senderFrame ? e.senderFrame.url : '';
    if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
    const t = getTool();
    const op = req && req.op;
    if (op === 'status') return t.status();
    if (op === 'install') return t.install();
    if (op === 'start') return t.start();
    if (op === 'folder') return t.cards();
    if (op === 'remove') return t.remove();
    if (op === 'page') return shell.openExternal(t.status().tool.page);
    throw new Error('Unknown request.');
  });
}
let gearWatched = null;
let gearTimer = null;
function gearFileInfo() {
  const p = config.gearFile;
  if (!p) {
    const auto = fribbelsAutosave();
    return { path: null, suggest: fs.existsSync(auto) ? auto : null };
  }
  // (aria / coach: watched exporter file; "missing" then means "not written yet")
  const isAria = path.dirname(p) === ariaTool().folder;
  const isCoach = /^epic7coach\.json$/i.test(path.basename(p));
  try {
    const st = fs.statSync(p);
    return { path: p, name: path.basename(p), mtime: st.mtimeMs, size: st.size, aria: isAria, coach: isCoach };
  } catch (_) {
    return { path: p, name: path.basename(p), missing: true, aria: isAria, coach: isCoach };
  }
}
function watchGearFile() {
  if (gearWatched) fs.unwatchFile(gearWatched);
  gearWatched = null;
  const p = config.gearFile;
  if (!p) return;
  gearWatched = p;
  fs.watchFile(p, { interval: 3000 }, (cur, prev) => {
    if (!cur.mtimeMs || cur.mtimeMs === prev.mtimeMs) return;
    // the optimizer may still be writing: tell the pages once it has been quiet for 2 s
    clearTimeout(gearTimer);
    gearTimer = setTimeout(() => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:gear-file-changed', gearFileInfo());
    }, 2000);
  });
}
function setGearFile(p) {
  config.gearFile = p || null;
  saveConfig();
  watchGearFile();
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:gear-file-changed', gearFileInfo());
  return gearFileInfo();
}
ipcMain.handle('e7:gear-file', async (e, act) => {
  if (act === 'info') return gearFileInfo();
  if (act === 'choose') {
    const auto = fribbelsAutosave();
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender) || undefined, {
      title: 'Which file should Orbis Lens re-import by itself?',
      defaultPath: config.gearFile || (fs.existsSync(auto) ? auto : app.getPath('documents')),
      filters: [{ name: 'gear.txt / Fribbels / Aria / Epic7Coach.json', extensions: ['txt', 'json'] }],
      properties: ['openFile'],
    });
    return r.canceled || !r.filePaths[0] ? gearFileInfo() : setGearFile(r.filePaths[0]);
  }
  if (act === 'autosave') return fs.existsSync(fribbelsAutosave()) ? setGearFile(fribbelsAutosave()) : gearFileInfo();
  // Aria Importer's file (DEVLOG #146): the one it wrote, or where it will write it (watched until it is there)
  if (act === 'aria') return setGearFile((ariaTool().exportFile() || {}).path || ariaTool().defaultExport);
  if (act === 'coach') return setGearFile((coachTool().exportFile() || {}).path || coachTool().defaultExport);
  if (act === 'stop') return setGearFile(null);
  if (act === 'read') {
    const info = gearFileInfo();
    if (!info.path || info.missing) return null;
    try {
      return { ...info, text: await fs.promises.readFile(info.path, 'utf8') };
    } catch (_) {
      return null;
    }
  }
  return null;
});
// ---- automatic backups (DEVLOG #125; desktop/autobackup.js) ---------------------------------------------------------
// The game watcher (always running) asks once at start and every few hours whether a backup is due; if so it packs the
// pages' storage (js/backup.js) and sends the text here. Kept in <userData>/backups, newest 10. config.autoBackup =
// { on (default true), lastAt }. The file name is made here; a page never chooses where anything is written.
const backupDir = () => path.join(app.getPath('userData'), 'backups');
const autoBackupCfg = () => ({ on: true, lastAt: null, ...(config.autoBackup || {}) });
function autoBackupStatus() {
  const c = autoBackupCfg();
  const files = autoBackupLib.list(backupDir());
  return { on: c.on !== false, lastAt: c.lastAt || null, due: c.on !== false && autoBackupLib.due(c.lastAt), folder: backupDir(), count: files.length, keep: autoBackupLib.KEEP, files };
}
function openBackupFolder() {
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
  } catch (_) { /* shown as an error below */ }
  return shell.openPath(backupDir());
}
ipcMain.handle('e7:auto-backup', async (e, req) => {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  const r = req || {};
  if (r.op === 'status') return autoBackupStatus();
  if (r.op === 'save') {
    const res = autoBackupLib.save(backupDir(), r.text); // only an Orbis Lens backup under 20 MB, or it throws
    config.autoBackup = { ...autoBackupCfg(), lastAt: new Date().toISOString() };
    saveConfig();
    return { ...autoBackupStatus(), name: res.name, removed: res.removed };
  }
  if (r.op === 'set') {
    config.autoBackup = { ...autoBackupCfg(), on: !!r.on };
    saveConfig();
    return autoBackupStatus();
  }
  if (r.op === 'open') {
    const err = await openBackupFolder();
    return { ok: !err, error: err || '' };
  }
  throw new Error('Unknown request.');
});
// ---- official record site (desktop/records.js): pages ask, the main process does the (spaced-out) lookups ----
let records = null;
ipcMain.handle('e7:records', async (e, req) => {
  // only the app's own pages
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  if (!records) records = recordsLib.create({ dir: path.join(app.getPath('userData'), 'records'), ...(process.env.E7_RECORDS_BASE ? { base: process.env.E7_RECORDS_BASE, userUrl: (w) => `${process.env.E7_RECORDS_BASE}users_${w}.json`, interval: 0 } : {}) });
  const r = req || {};
  if (r.op === 'game') return records.game(String(r.name || ''), r.params || {});
  if (r.op === 'find') return records.find(String(r.world || ''), String(r.name || ''));
  if (r.op === 'near') return records.near(String(r.world || ''), String(r.text || ''));
  if (r.op === 'status') return records.status();
  throw new Error('Unknown request.');
});
// ---- Secret Shop refresher (DEVLOG #144; desktop/shopbot.js; the rule and its one exception are in CLAUDE.md) ----
// Orbis Lens itself sends nothing to the game: this starts and stops the separate, downloaded engine of
// "E7 Secret Shop Refresh", and only when a page of the app asks (the owner pressing Start on the Summon page).
// E7_SHOP_TEST (tests only): a JSON file { engine, args, dir } that is run instead of the engine.
let shop = null;
function shopBot() {
  if (shop) return shop;
  let test = null;
  if (process.env.E7_SHOP_TEST) {
    try {
      test = JSON.parse(fs.readFileSync(process.env.E7_SHOP_TEST, 'utf8'));
    } catch (_) { /* a bad test file: behave like the real app */ }
  }
  shop = shopLib.create({
    dir: path.join(app.getPath('userData'), 'shop'),
    logic: require(path.join(ROOT, 'js', 'shopbot.js')),
    test,
    fetchImpl: (url, opts) => net.fetch(url, opts), // the app's own network (follows the PC's proxy settings)
    onChange: (st) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:shop-changed', st);
    },
  });
  return shop;
}
ipcMain.handle('e7:shop', async (e, req) => {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  const r = req || {};
  const bot = shopBot();
  if (r.op === 'status') return bot.status();
  if (r.op === 'install') return bot.install();
  if (r.op === 'remove') return bot.remove();
  if (r.op === 'start') return bot.start(r.settings || {}, { dryRun: !!r.dryRun });
  if (r.op === 'stop') return bot.stop();
  if (r.op === 'open') {
    try {
      fs.mkdirSync(bot.engineDir, { recursive: true });
    } catch (_) { /* shown as an error by openPath */ }
    return shell.openPath(bot.engineDir);
  }
  throw new Error('Unknown request.');
});
// ---- Artena's Idle Forge helper (DEVLOG #152; desktop/forgebot.js; the owner's decision, see CLAUDE.md) ----
// The page decides each step from the watcher's reading; this turns a place on the game picture into a screen pixel of
// the tracked game window (the same mapping the overlay uses) and hands it to the clicker. Only with the game window
// picked and tracked, and only while that window is in front. E7_FORGE_TEST (tests only): a JSON file
// { helper: [program, ...args], hwnd, rect } that runs a stand-in clicker on a made-up game window.
let forge = null;
let forgeTest;
function forgeBot() {
  if (forge) return forge;
  forgeTest = null;
  if (process.env.E7_FORGE_TEST) {
    try {
      forgeTest = JSON.parse(fs.readFileSync(process.env.E7_FORGE_TEST, 'utf8'));
    } catch (_) { /* a bad test file: behave like the real app */ }
  }
  forge = forgeLib.create({
    dir: path.join(app.getPath('userData'), 'forge'),
    test: forgeTest && forgeTest.helper ? { helper: forgeTest.helper } : null,
    onChange: (st) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:forge-changed', st);
    },
  });
  return forge;
}
function forgeGame() {
  if (forgeTest && forgeTest.rect) return { hwnd: forgeTest.hwnd || '1', rect: { ...forgeTest.rect, front: true } };
  if (!tracker || !tracker.hwnd) return { error: 'Pick the game window first (Overlay menu → Pick the game window…): the helper clicks only in that window.' };
  const s = gameState;
  if (!s || s.gone || !s.w || !s.h) return { error: 'The game window is not being followed yet. Is the game open?' };
  if (s.min) return { error: 'paused: the game is minimised' };
  return { hwnd: tracker.hwnd, rect: s };
}
ipcMain.handle('e7:forge', async (e, req) => {
  const url = e.senderFrame ? e.senderFrame.url : '';
  if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed.');
  const r = req || {};
  const bot = forgeBot();
  if (r.op === 'status') return { ...bot.status(), game: !forgeGame().error };
  if (r.op === 'stop') return bot.stop();
  if (r.op === 'start') {
    const g = forgeGame();
    if (g.error) throw new Error(g.error);
    return bot.start({ stopKey: r.stopKey, hwnd: g.hwnd, scale: g.rect.w / 1920 });
  }
  if (r.op === 'act') {
    const g = forgeGame();
    if (g.error) return { ok: false, why: g.error };
    if (!g.rect.front) return { ok: false, why: 'paused: the game is not the window in front' };
    const FB = require(path.join(ROOT, 'js', 'forgebot.js'));
    const p = FB.toScreen(Number(r.fx), Number(r.fy), g.rect);
    if (!p) return { ok: false, why: 'not a place in the game' };
    return bot.act({ x: p.x, y: p.y, button: r.button === 'right' ? 'right' : 'left' });
  }
  throw new Error('Unknown request.');
});
// The overlay's clickable markers (DEVLOG #73): only the overlay page may switch these, and only for itself.
ipcMain.on('e7:overlay-mouse', (e, on) => {
  if (!overlay || overlay.isDestroyed() || e.sender !== overlay.webContents) return;
  overlay.setIgnoreMouseEvents(!on, { forward: true });
});
ipcMain.on('e7:overlay-focus', (e, on) => {
  if (!overlay || overlay.isDestroyed() || e.sender !== overlay.webContents) return;
  overlay.setFocusable(!!on); // typing a name needs the keyboard; given back to the game when done
  if (on) overlay.focus();
  else overlay.blur();
});
ipcMain.on('e7:version', (e) => {
  e.returnValue = app.getVersion();
});
// ---- developer tool: collect game screenshots automatically (for improving the readers) ----
// the pictures folder: 'Orbis Lens' (DEVLOG #81); an existing 'Orbis Lens' folder (the old name) keeps being used
const picRoot = () => {
  const old = path.join(app.getPath('pictures'), 'Orbis Lens');
  return fs.existsSync(old) ? old : path.join(app.getPath('pictures'), 'Orbis Lens');
};
const devFolder = () => path.join(picRoot(), new Date().toISOString().slice(0, 10));
let devCount = 0;
ipcMain.on('e7:dev', (e) => {
  e.returnValue = { on: !!config.devCapture, folder: devFolder(), count: devCount };
});
/** { dataUrl (PNG), meta } from the game watcher -> <Pictures>/Orbis Lens (or the old Orbis Lens folder)/<date>/<time>-<screen>.png + .json */
ipcMain.on('e7:dev-shot', (_e, shot) => {
  if (!config.devCapture || !shot || !/^data:image\/png;base64,/.test(shot.dataUrl || '')) return;
  try {
    const dir = devFolder();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
    const tag = String((shot.meta && shot.meta.screen) || 'unknown').replace(/[^a-z0-9-]/gi, '').slice(0, 30) || 'unknown';
    const base = path.join(dir, `${stamp}-${tag}-${++devCount}`);
    fs.writeFileSync(base + '.png', Buffer.from(shot.dataUrl.split(',')[1], 'base64'));
    fs.writeFileSync(base + '.json', JSON.stringify(shot.meta || {}, null, 2));
  } catch (_) { /* disk full / no permission: skip */ }
});
/**
 * One small zip of the newest collected screenshots (JPEG, 1600 px wide, with their notes), at most ~25 MB, on the
 * Desktop: the owner can send only 5 pictures / 30 MB per message (DEVLOG #68).
 */
function packPictures() {
  const root = picRoot();
  let dirs = [];
  try {
    dirs = fs.readdirSync(root).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().slice(-3).map((d) => path.join(root, d));
  } catch (_) { /* no folder yet */ }
  const out = path.join(app.getPath('desktop'), `OrbisLens-pictures-for-Claude-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.zip`);
  const shrink = (p) => {
    let img = nativeImage.createFromPath(p);
    const { width } = img.getSize();
    if (width > 1600) img = img.resize({ width: 1600, quality: 'better' });
    return img.toJPEG(80);
  };
  let r = { file: null, pictures: 0 };
  try {
    r = packLib.pack({ dirs, out, shrink });
  } catch (e) {
    dialog.showMessageBox({ type: 'error', message: `Could not pack the pictures: ${e.message}` });
    return;
  }
  if (!r.file) {
    dialog.showMessageBox({ type: 'info', message: 'No collected screenshots yet.', detail: 'Turn on Developer → "Collect screenshots automatically", play, then pack them.' });
    return;
  }
  shell.showItemInFolder(r.file);
  dialog.showMessageBox({ type: 'info', message: `${r.pictures} pictures packed into one file (${(r.bytes / 1048576).toFixed(1)} MB) on your Desktop.`, detail: `${path.basename(r.file)}\n\nSend this ONE file to Claude: it counts as one attachment. The pictures stay on this PC until you send them.` });
}
function setDevCapture(on) {
  config.devCapture = !!on;
  saveConfig();
  if (vision && !vision.isDestroyed()) vision.webContents.send('e7:dev-changed', config.devCapture);
  buildMenu();
}

// Guild War reminder (desktop/reminder.js): the watcher read "War Begins in 29h" on the standby page (or a guildmate's
// reading arrived on the Guild War page) -> one desktop notification about 30 minutes before the war.
const warReminder = reminderLib.create({
  load: () => config.warReminder || {},
  save: (v) => {
    config.warReminder = v;
    saveConfig();
  },
  notify: ({ title, body }) => {
    try {
      const n = new Notification({ title, body });
      n.on('click', () => {
        if (!main) return;
        main.show();
        main.focus();
        main.loadURL(`${ORIGIN}/guild.html`);
      });
      n.show();
    } catch (_) { /* notifications are switched off in the system */ }
  },
});
ipcMain.on('e7:guild-standby', (e, d) => {
  if (!String(e.senderFrame && e.senderFrame.url).startsWith(ORIGIN)) return;
  if (d && typeof d.beginsAt === 'string') warReminder.set(d.beginsAt);
});
ipcMain.on('e7:war-reminder', (e) => {
  e.returnValue = warReminder.state();
});

// a hidden window (the game watcher) shows itself while it needs the user, e.g. "Where is the game?"
ipcMain.on('e7:show-self', (e, show) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w === overlay) return;
  if (show) {
    w.show();
    w.focus();
  } else if (w === vision) w.hide();
});
// zoom is shared by every window of the same origin (e7://app), so the overlay scales its own items by overlayZoom / zoom
ipcMain.on('e7:zoom', (e) => {
  e.returnValue = { zoom: config.zoom, overlayZoom: config.overlayZoom };
});
ipcMain.on('e7:capture', (e) => {
  const c = config.capture;
  e.returnValue = { mode: c ? c.mode : 'screen', name: c ? c.name : '', chosen: !!c, tracked: !!(tracker && gameState && gameState.w) };
});
function overlayStatus() {
  const c = config.capture;
  const b = overlay && !overlay.isDestroyed() ? overlay.getBounds() : null;
  return {
    on: !!config.overlay,
    visible: !!(overlay && !overlay.isDestroyed() && overlay.isVisible()),
    bounds: b,
    mode: c ? c.mode : 'not chosen',
    platform: process.platform,
    tracking: !!tracker,
    gameState,
    lastStateAgoMs: ovStatus.lastStateAt ? Date.now() - ovStatus.lastStateAt : null,
    fallback: ovStatus.fallback,
    error: ovStatus.error,
    display: gameDisplay().bounds,
  };
}
ipcMain.on('e7:overlay-status', (e) => {
  e.returnValue = overlayStatus();
});

function setCapture(choice) {
  config.capture = { mode: choice.mode === 'window' ? 'window' : 'screen', id: choice.id, name: choice.name };
  if (choice.mode !== 'window' && choice.displayId) {
    config.displayId = Number(choice.displayId) || choice.displayId;
    config.capture.displayId = config.displayId;
  }
  saveConfig();
  if (config.capture.mode === 'window') trackGame(choice.id);
  else stopTracking();
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('e7:capture-changed', { mode: config.capture.mode, name: config.capture.name });
  buildMenu();
}

/** Find the chosen source again (window ids change when the game restarts; then match by title). */
async function resolveSource() {
  let c = config.capture;
  if (!c) {
    c = await pickWindow(undefined, { auto: true });
    if (!c) return null;
  }
  const list = await listSources();
  if (c.mode === 'window') {
    const w = list.find((s) => s.id === c.id) || list.find((s) => !s.id.startsWith('screen') && s.name === c.name);
    if (w) {
      if (w.id !== c.id) {
        c.id = w.id;
        saveConfig();
      }
      trackGame(w.id);
      return w;
    }
    if (notFoundAsked) return null;
    notFoundAsked = true;
    const again = await pickWindow(`The game window "${c.name}" wasn't found (is the game open and not minimized?). Pick it again, or choose a whole screen.`, { auto: true });
    return again ? resolveSource() : null;
  }
  const d = gameDisplay();
  return list.find((s) => String(s.display_id) === String(d.id)) || list.find((s) => s.id.startsWith('screen')) || null;
}

/** getDisplayMedia() in any page -> the game window (or display), no browser picker. */
function autoCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, callback) => {
    let src = null;
    try {
      src = await resolveSource();
    } catch (_) { /* treated as cancelled */ }
    try {
      if (src) callback({ video: src });
      else callback(); // cancelled: the page's getDisplayMedia() rejects
    } catch (_) { /* already answered */ }
  });
}

// ------------------------------------------------------------ right-click snaps (DEVLOG #110)
// In the PC game right-click is "back": the window tracker (only while the game is in front, only that one button)
// says when it goes down, and the game watcher keeps the picture as it is, before the game leaves it: a quick snap,
// the same as Ctrl+Shift+D. Works when the app follows the game WINDOW (Game window → Pick the game window…).
// `at` (DEVLOG #111): when the click happened; the watcher takes its picture from just before then.
let lastRclick = 0;
function rightClickSnap(at) {
  const now = Date.now();
  if (!config.rclickSnap || now - lastRclick < 200) return; // (one click, not a bounce; a quick second "back" counts)
  lastRclick = now;
  if (vision && !vision.isDestroyed()) vision.webContents.send('e7:hotkey', 'snap', { at: at || now, rclick: true });
}
function setRclickSnap(on) {
  config.rclickSnap = !!on;
  saveConfig();
  // the tracker only reads the button when asked: a new one with the new setting, the old one kept until then (the
  // overlay stays where it is, DEVLOG #111); no tracker (it failed, or not started yet): try again
  if (tracker && tracker.sourceId) trackGame(tracker.sourceId, { renew: true });
  else if (windowModeOnWindows() && config.capture && config.capture.id) trackGame(config.capture.id);
  buildMenu();
}
/** The menu line: on / off, and why it can't work now. */
function rclickLabel() {
  const base = 'Snap on right-click in the game';
  if (!IS_WIN) return `${base} (Windows only)`;
  if (!windowModeOnWindows()) return `${base} (needs Pick the game window…)`;
  if (!tracker && ovStatus.error) return `${base} (not working: the window tracker stopped)`;
  return `${base} (only while the game is in front)`;
}

// ------------------------------------------------------------ overlay follows the game window
function trackGame(sourceId, { renew = false } = {}) {
  const hwnd = wintrack.hwndOf(sourceId);
  if (tracker && tracker.hwnd === hwnd && !renew) return;
  if (renew && tracker && tracker.hwnd === hwnd) {
    // the same window, new settings: swap the tracker without hiding or moving the overlay meanwhile
    tracker.stop();
    tracker = null;
  } else stopTracking();
  if (!hwnd || !IS_WIN) return;
  const t = wintrack.track(hwnd, process.pid, (s) => tracker === t && onGameState(s), { dir: app.getPath('userData'), force: IS_WIN, rclick: !!config.rclickSnap });
  tracker = t;
  tracker.hwnd = hwnd;
  tracker.sourceId = sourceId;
  ovStatus.trackingSince = Date.now();
  // no answer in time: don't leave the overlay hidden, show it over the display (and say why)
  setTimeout(() => {
    if (tracker === t && !gameState) trackerFailed(`no answer from the window tracker in ${TRACK_WAIT_MS / 1000} s`);
  }, TRACK_WAIT_MS);
}
function stopTracking() {
  if (tracker) tracker.stop();
  tracker = null;
  gameState = null;
  placeOverlay();
}
function trackerFailed(text) {
  ovStatus.error = text;
  ovStatus.failedAt = Date.now();
  ovStatus.fallback = true;
  console.warn('[overlay] window tracker:', text);
  if (tracker) tracker.stop();
  tracker = null;
  gameState = null;
  placeOverlay();
  buildMenu(); // (the right-click snap line says it can't work now)
}
function onGameState(s) {
  if (s.failed) return trackerFailed(s.failed);
  if (s.rclick) return rightClickSnap(s.at);
  gameState = s;
  ovStatus.lastStateAt = Date.now();
  ovStatus.fallback = false;
  ovStatus.error = '';
  if (!overlay) return;
  if (s.gone) {
    stopTracking();
    return;
  }
  if (s.min || !s.w || !s.h) return overlay.hide();
  const r = screen.screenToDipRect ? screen.screenToDipRect(null, { x: s.x, y: s.y, width: s.w, height: s.h }) : { x: s.x, y: s.y, width: s.w, height: s.h };
  overlay.setBounds(r);
  if (config.overlay && s.front) showOverlay();
  else overlay.hide();
}
/** Show without taking focus; the first time it really appears, the overlay shows its "✓ overlay" badge. */
function showOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  if (!overlay.isVisible()) overlay.showInactive();
  if (!ovStatus.shownOnce) {
    ovStatus.shownOnce = true;
    overlay.webContents.send('e7:hotkey', 'overlay-badge');
  }
}

function createMain() {
  main = new BrowserWindow({
    width: 1280,
    height: 860,
    title: `Orbis Lens ${app.getVersion()}`,
    icon: ICON, // (Windows takes the program's own icon anyway; this is for the other systems and `npm start`)
    backgroundColor: '#090c1c', // the pages' night colour (css/styles.css --bg), shown until a page has drawn
    webPreferences: { backgroundThrottling: false, preload: PRELOAD }, // keep reading the game while this window is behind it
  });
  main.loadURL(`${ORIGIN}/index.html`);
  // bigger text by default (View menu / Ctrl + Ctrl − Ctrl 0 to change; remembered)
  main.webContents.on('did-finish-load', () => main.webContents.setZoomFactor(config.zoom));
  main.webContents.on('did-create-window', (child, details) => {
    const name = details && details.frameName;
    const mini = name === 'rta-mini' || name === 'e7-guild-mini';
    // a mini window keeps its text a little smaller than the main window, and has no menu bar
    const zoom = mini ? Math.max(0.8, config.zoom - 0.25) : config.zoom;
    child.webContents.setZoomFactor(zoom); // about:blank pop-outs may never fire did-finish-load
    child.webContents.on('did-finish-load', () => child.webContents.setZoomFactor(zoom));
    if (mini) {
      child.removeMenu();
      const keep = () => {
        if (child.isDestroyed()) return;
        config.miniBounds = { ...(config.miniBounds || {}), [name]: child.getBounds() };
        saveConfig();
      };
      child.on('moved', keep);
      // the RTA mini window: as tall as what it shows (a page cannot resize its own window here); width as left
      if (name === 'rta-mini') {
        let lastH = 0;
        const fit = setInterval(async () => {
          if (child.isDestroyed()) return clearInterval(fit);
          try {
            const css = await child.webContents.executeJavaScript("(() => { const r = document.getElementById('pip-root'); return r ? Math.ceil(r.getBoundingClientRect().bottom + 8) : 0; })()");
            const h = Math.max(80, Math.min(700, Math.round(css * zoom)));
            if (css && Math.abs(h - lastH) > 3) {
              lastH = h;
              child.setContentSize(child.getContentSize()[0], h);
            }
          } catch (_) { /* page not ready */ }
        }, 700);
        child.on('closed', () => clearInterval(fit));
      }
      child.on('resized', keep); // (the width you give it is kept; the RTA mini's height follows its content)
    }
  });
  // pop-out windows (mini windows) stay on top of the game
  main.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // a link to another site (e.g. from the profile card gallery shown in the Cards page, DEVLOG #154) opens in the
    // browser, never as an app window
    if (!String(url || '').startsWith(`${ORIGIN}/`) && url !== 'about:blank') {
      if (/^https:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    }
    const mini = frameName === 'rta-mini' || frameName === 'e7-guild-mini';
    // small (it sits over the game; DEVLOG #68: the old 380×620 blocked the view), no menu bar, where it was last time;
    // the page fits the height to what it shows
    const b = (config.miniBounds || {})[frameName] || {};
    const at = Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: b.x, y: b.y } : {};
    return { action: 'allow', overrideBrowserWindowOptions: mini ? { alwaysOnTop: true, width: b.width || (frameName === 'rta-mini' ? 270 : 380), height: b.height || (frameName === 'rta-mini' ? 230 : 620), minWidth: 200, minHeight: 90, ...at, autoHideMenuBar: true, backgroundColor: '#090c1c', webPreferences: { backgroundThrottling: false } } : { backgroundColor: '#090c1c' } };
  });
  main.on('closed', () => {
    main = null;
    app.quit();
  });
}

/** The game watcher: always running in the background, whatever page the main window shows. */
function createVision() {
  vision = new BrowserWindow({
    show: false,
    width: 1000,
    height: 760,
    title: 'Orbis Lens · Game watcher',
    backgroundColor: '#12131a',
    autoHideMenuBar: true,
    webPreferences: { backgroundThrottling: false, preload: PRELOAD },
  });
  vision.loadURL(`${ORIGIN}/vision.html`);
  vision.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); // closing it only hides it; it keeps watching
    vision.hide();
  });
  vision.on('closed', () => (vision = null));
}

function createOverlay() {
  const b = gameDisplay().bounds;
  overlay = new BrowserWindow({
    ...b,
    transparent: true,
    frame: false,
    resizable: true, // so it can follow the game window's size (it never takes mouse input)
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false, // shown by showOverlay() once we know where the game is
    webPreferences: { backgroundThrottling: false, preload: PRELOAD },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  // clicks go straight through to the game; the pointer's moves are still passed on (forward) so the overlay sees
  // when it is over one of its clickable markers, and only then takes the mouse (DEVLOG #73)
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.setContentProtection(true); // not visible to screen capture -> readers never read the overlay itself
  overlay.setVisibleOnAllWorkspaces(true);
  overlay.loadURL(`${ORIGIN}/overlay.html?desktop=1`);
  overlay.webContents.once('did-finish-load', () => placeOverlay());
  // (no setZoomFactor here: zoom is shared per origin with the main window; overlay.html scales its items itself)
}

const windowModeOnWindows = () => IS_WIN && config.capture && config.capture.mode === 'window';
function placeOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  if (tracker && gameState) return onGameState(gameState); // window mode: the tracker places it
  if (tracker) return; // waiting for the tracker's first answer (at most TRACK_WAIT_MS, then the fallback)
  overlay.setBounds(gameDisplay().bounds);
  // window mode without a working tracker: still show it over the display (lines up with borderless fullscreen)
  if (windowModeOnWindows() && !ovStatus.fallback) return overlay.hide(); // game window not found yet
  if (config.overlay) showOverlay();
  else overlay.hide();
}

function buildMenu() {
  const displays = screen.getAllDisplays();
  const template = [
    {
      label: 'Orbis Lens',
      submenu: [
        { label: 'Home', click: () => main && main.loadURL(`${ORIGIN}/index.html`) },
        { label: 'RTA', click: () => main && main.loadURL(`${ORIGIN}/rta.html`) },
        { label: 'Gear', click: () => main && main.loadURL(`${ORIGIN}/gear.html`) },
        { label: 'Guild War', click: () => main && main.loadURL(`${ORIGIN}/guild.html`) },
        { label: 'Live (overlay & screens)', click: () => main && main.loadURL(`${ORIGIN}/live.html`) },
        { type: 'separator' },
        { label: 'Check for updates…', click: () => updater.check(true) },
        { label: updater.statusText(), enabled: false },
        { label: `Version ${app.getVersion()} · release notes`, click: () => shell.openExternal(updater.RELEASES) },
        // everything the app keeps is in this one folder on this PC (matches, notes, settings, Guild War records,
        // top players' games): shown on request (the owner asked where it all is, DEVLOG #60)
        { label: 'Open the folder where the app keeps its data', click: () => shell.openPath(app.getPath('userData')) },
        { label: 'Open the folder with the daily backups', click: openBackupFolder },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Bigger text', accelerator: 'CmdOrCtrl+=', click: () => setZoom(config.zoom + 0.1) },
        { label: 'Bigger text', accelerator: 'CmdOrCtrl+Plus', visible: false, acceleratorWorksWhenHidden: true, click: () => setZoom(config.zoom + 0.1) },
        { label: 'Smaller text', accelerator: 'CmdOrCtrl+-', click: () => setZoom(config.zoom - 0.1) },
        { label: 'Normal size (125%)', accelerator: 'CmdOrCtrl+0', click: () => setZoom(1.25) },
      ],
    },
    {
      label: 'Game window',
      submenu: [
        { label: config.capture ? `Reading: ${config.capture.mode === 'window' ? 'window' : 'screen'} "${config.capture.name}"` : 'Reading: not chosen yet', enabled: false },
        { label: 'Pick the game window…', click: () => pickWindow() },
        { label: 'Show the game watcher', click: () => vision && (vision.show(), vision.focus()) },
        { label: 'Quick snap of the game (read in turn)', accelerator: 'Ctrl+Shift+D', registerAccelerator: false, click: () => vision && !vision.isDestroyed() && vision.webContents.send('e7:hotkey', 'snap') },
        { label: rclickLabel(), type: 'checkbox', checked: !!config.rclickSnap, click: (mi) => setRclickSnap(mi.checked) },
        { label: 'Save a game picture (to draw boxes on later)', accelerator: 'Ctrl+Shift+S', click: savePicture },
        { type: 'separator' },
        { label: 'The game watcher restarts by itself after a change.', enabled: false },
      ],
    },
    {
      label: 'Developer',
      submenu: [
        { label: 'Copy report for Claude (what the app sees and did)', click: () => main && main.webContents.send('e7:hotkey', 'copy-report') },
        { type: 'separator' },
        { label: 'Collect screenshots automatically (to improve the readers)', type: 'checkbox', checked: !!config.devCapture, click: (mi) => setDevCapture(mi.checked) },
        { label: 'Pack the newest screenshots into one file for Claude (on the Desktop)', click: packPictures },
        { label: 'Open the screenshot folder', click: () => { fs.mkdirSync(devFolder(), { recursive: true }); shell.openPath(devFolder()); } },
        { label: `Saves a PNG + notes when the game screen changes (and once a minute). Stays on this PC.`, enabled: false },
      ],
    },
    {
      label: 'Overlay',
      submenu: [
        // says what it is now (DEVLOG #72: the owner could not tell whether it was on)
        { label: config.overlay ? 'Overlay is ON: click to hide it' : 'Overlay is OFF: click to show it', accelerator: 'Ctrl+Shift+O', click: toggleOverlay },
        { label: 'Show a test card (is the overlay working?)', click: () => {
          if (!config.overlay) toggleOverlay();
          if (overlay && !overlay.isDestroyed()) overlay.webContents.send('e7:hotkey', 'overlay-test');
        } },
        { label: 'Overlay status (is it working?)…', click: showOverlayStatus },
        { label: 'Bigger overlay text', click: () => setOverlayZoom(config.overlayZoom + 0.15) },
        { label: 'Smaller overlay text', click: () => setOverlayZoom(config.overlayZoom - 0.15) },
        { type: 'separator' },
        ...displays.map((d, i) => ({
          label: `Game is on display ${i + 1} (${d.size.width}×${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ' · primary' : ''}`,
          type: 'radio',
          checked: d.id === gameDisplay().id,
          click: () => {
            config.displayId = d.id;
            if (config.capture && config.capture.mode === 'screen') config.capture.displayId = d.id;
            saveConfig();
            placeOverlay();
          },
        })),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function sendZoom() {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send('e7:zoom-changed', { zoom: config.zoom, overlayZoom: config.overlayZoom });
}
function setZoom(z) {
  config.zoom = clampZoom(z);
  saveConfig();
  for (const w of BrowserWindow.getAllWindows()) if (w !== overlay && !w.isDestroyed()) w.webContents.setZoomFactor(config.zoom);
  sendZoom();
}
function setOverlayZoom(z) {
  config.overlayZoom = clampZoom(z);
  saveConfig();
  sendZoom();
}

/** Ctrl+Shift+S: the game watcher saves a picture of the game (js/pictures.js) to calibrate on after the match. */
function savePicture() {
  if (vision && !vision.isDestroyed()) vision.webContents.send('e7:hotkey', 'save-picture');
}

function toggleOverlay() {
  if (!overlay) return;
  config.overlay = !config.overlay;
  saveConfig();
  if (!config.overlay) overlay.hide();
  else placeOverlay();
  buildMenu(); // the menu says ON / OFF
  // and a short notice, also when switched with Ctrl+Shift+O while the game is in front
  try {
    if (Notification.isSupported()) new Notification({ title: 'Orbis Lens', body: config.overlay ? 'Overlay ON: shown on the game' : 'Overlay OFF: hidden (Ctrl+Shift+O shows it again)', silent: true }).show();
  } catch (_) { /* no notifications on this system */ }
  if (config.overlay && overlay && !overlay.isDestroyed()) overlay.webContents.send('e7:hotkey', 'overlay-badge'); // the small ✓ badge on the game
}

/** Overlay → Overlay status: plain words for "why don't I see it?" */
function overlayStatusText(st = overlayStatus()) {
  const lines = [];
  lines.push(`Overlay: ${st.on ? 'on' : 'OFF (Ctrl+Shift+O turns it on)'} · ${st.visible ? 'visible' : 'hidden right now'}`);
  if (st.mode === 'window') {
    if (st.tracking && st.gameState && st.gameState.w) {
      lines.push(`Following the game window at ${st.gameState.x},${st.gameState.y} (${st.gameState.w}×${st.gameState.h}).`);
      if (!st.gameState.front) lines.push('Hidden because another program is in front of the game. Click the game and it comes back.');
    } else if (st.tracking && st.gameState && st.gameState.min) lines.push('Hidden because the game window is minimized.');
    else if (st.tracking) lines.push('Looking for the game window…');
    else if (st.fallback) lines.push(`Couldn't follow the game window, so the overlay covers the whole display instead (lines up exactly when the game runs borderless fullscreen).`, `Reason: ${st.error}`);
    else lines.push('The game window isn\'t open (or wasn\'t found). Start the game, or Game window → Pick the game window.');
  } else if (st.mode === 'screen') lines.push('Covering the whole display the game is on.');
  else lines.push('No game window chosen yet: Game window → Pick the game window.');
  lines.push('Test: Overlay → Show a test card. A green card should appear on top of the game for 5 seconds.');
  return lines.join('\n');
}
function showOverlayStatus() {
  const { dialog } = require('electron');
  dialog.showMessageBox(main || undefined, { type: 'info', title: 'Overlay status', message: 'Overlay status', detail: overlayStatusText() });
}

app.whenReady().then(() => {
  loadConfig();
  serveFiles();
  autoCapture();
  createMain();
  createOverlay();
  createVision();
  watchGearFile(); // DEVLOG #94
  buildMenu();
  warReminder.restore();
  updater.init(() => main, () => buildMenu()); // checks at start; the menu line shows when and what it found
  // window mode: start following the game window right away (if it's open)
  if (config.capture && config.capture.mode === 'window') resolveSourceQuiet();
  globalShortcut.register('Ctrl+Shift+O', toggleOverlay);
  globalShortcut.register('Ctrl+Shift+E', () => main && (main.show(), main.focus()));
  globalShortcut.register('Ctrl+Shift+S', savePicture);
  // a quick snap of the game, read in turn by the game watcher (DEVLOG #109)
  globalShortcut.register('Ctrl+Shift+D', () => vision && !vision.isDestroyed() && vision.webContents.send('e7:hotkey', 'snap'));
  screen.on('display-added', buildMenu);
  screen.on('display-removed', () => {
    buildMenu();
    placeOverlay();
  });
});
async function resolveSourceQuiet() {
  const c = config.capture;
  if (!c || c.mode !== 'window' || tracker) return;
  if (ovStatus.failedAt && Date.now() - ovStatus.failedAt < TRACK_RETRY_MS) return; // failed recently: keep the fallback a while
  const list = await listSources().catch(() => []);
  const w = list.find((s) => s.id === c.id) || list.find((s) => !s.id.startsWith('screen') && s.name === c.name);
  if (w) trackGame(w.id);
}
// the game was closed or not open yet: look for its window again every few seconds
setInterval(() => {
  if (app.isReady() && windowModeOnWindows() && !tracker) resolveSourceQuiet();
}, 4000);
if (process.env.E7_TEST_WIN === '1') global.__e7test = { trackGame, overlayStatusText };
app.on('before-quit', () => {
  quitting = true;
  if (shop) shop.dispose(); // a run never goes on without the app
  if (forge) forge.dispose();
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (tracker) tracker.stop();
});
