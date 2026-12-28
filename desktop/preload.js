/*
 * Small bridge between the pages and the desktop app (no Node access for pages).
 *   E7Desktop.capture()      -> { mode: 'window' | 'screen', name, chosen, tracked }  what getDisplayMedia() will capture
 *   E7Desktop.pickWindow()   -> opens the "Which window is the game?" picker; resolves with the new choice
 *   E7Desktop.onCapture(cb)  -> called when the choice changes
 *   E7Desktop.onHotkey(cb)     -> global shortcuts handled by a page ('save-picture' = Ctrl+Shift+S)
 *   E7Desktop.dev() / onDev(cb) / saveDevShot(png, meta) -> Developer → Collect screenshots automatically
 *   E7Desktop.showSelf(bool)   -> show/hide this window (the hidden game watcher shows itself to ask something)
 *   E7Desktop.zoom() / onZoom(cb) -> { zoom, overlayZoom } (overlay.html scales its items by overlayZoom / zoom)
 *   E7Desktop.records.game(name, params) / .find(world, name) / .status()  -> the official record site (desktop/records.js)
 *   E7Desktop.guildStandby({ beginsAt }) / warReminder() -> Guild War reminder before the next war (desktop/reminder.js)
 *   E7Desktop.gearFile.info() / choose() / useAutosave() / stop() / read() / onChanged(cb) -> the file re-imported by
 *                              itself (gear.txt or the Fribbels optimizer's autosave.json), DEVLOG #94
 *   E7Desktop.autoBackup.status() / save(text) / setOn(bool) / open() -> the daily backups in <userData>/backups (#125)
 *   E7Desktop.shop.status() / install() / remove() / start(settings, { dryRun }) / stop() / open() / onChanged(cb) -> the
 *                              Secret Shop refresher: the separate, downloaded engine (desktop/shopbot.js, DEVLOG #144)
 *   E7Desktop.forge.status() / start(stopKey) / act({ fx, fy, button }) / stop() / onChanged(cb) -> the Idle Forge
 *                              helper's clicker (desktop/forgebot.js, DEVLOG #152): one click at a place on the game picture
 *   E7Desktop.overlayStatus()  -> { on, visible, bounds, mode, tracking, gameState, fallback, error, … } (Live page, report)
 * Used by js/game-area.js (no box needed when only the game window is captured) and overlay.html.
 * The picker page (desktop/picker.html) also uses sources() / choose().
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('E7Desktop', {
  capture: () => ipcRenderer.sendSync('e7:capture'),
  pickWindow: () => ipcRenderer.invoke('e7:pick'),
  onCapture: (cb) => ipcRenderer.on('e7:capture-changed', (_e, c) => cb(c)),
  zoom: () => ipcRenderer.sendSync('e7:zoom'),
  version: () => ipcRenderer.sendSync('e7:version'),
  overlayStatus: () => ipcRenderer.sendSync('e7:overlay-status'),
  // the overlay's clickable markers (DEVLOG #73): take the mouse / the keyboard only while one is used
  overlayMouse: (on) => ipcRenderer.send('e7:overlay-mouse', !!on),
  overlayFocus: (on) => ipcRenderer.send('e7:overlay-focus', !!on),
  records: {
    game: (name, params) => ipcRenderer.invoke('e7:records', { op: 'game', name, params }),
    find: (world, name) => ipcRenderer.invoke('e7:records', { op: 'find', world, name }),
    near: (world, text) => ipcRenderer.invoke('e7:records', { op: 'near', world, text }), // names close to a text read from the screen

    status: () => ipcRenderer.invoke('e7:records', { op: 'status' }),
  },
  guildStandby: (d) => ipcRenderer.send('e7:guild-standby', { beginsAt: d && d.beginsAt }),
  warReminder: () => ipcRenderer.sendSync('e7:war-reminder'),
  showSelf: (show) => ipcRenderer.send('e7:show-self', !!show),
  // gear.txt / the Fribbels autosave re-imported by itself (DEVLOG #94): info / choose / autosave / stop / read
  gearFile: {
    info: () => ipcRenderer.invoke('e7:gear-file', 'info'),
    choose: () => ipcRenderer.invoke('e7:gear-file', 'choose'),
    useAutosave: () => ipcRenderer.invoke('e7:gear-file', 'autosave'),
    useAria: () => ipcRenderer.invoke('e7:gear-file', 'aria'), // Aria Importer's file (DEVLOG #146)
    useCoach: () => ipcRenderer.invoke('e7:gear-file', 'coach'), // Epic7Coach Tool's Epic7Coach.json
    stop: () => ipcRenderer.invoke('e7:gear-file', 'stop'),
    read: () => ipcRenderer.invoke('e7:gear-file', 'read'),
    onChanged: (cb) => ipcRenderer.on('e7:gear-file-changed', (_e, info) => cb(info)),
  },
  // automatic daily backups (DEVLOG #125; desktop/autobackup.js): the game watcher saves, the home page shows / switches
  autoBackup: {
    status: () => ipcRenderer.invoke('e7:auto-backup', { op: 'status' }), // { on, lastAt, due, folder, count, keep, files }
    save: (text) => ipcRenderer.invoke('e7:auto-backup', { op: 'save', text: String(text) }),
    setOn: (on) => ipcRenderer.invoke('e7:auto-backup', { op: 'set', on: !!on }),
    open: () => ipcRenderer.invoke('e7:auto-backup', { op: 'open' }),
  },
  // Aria Importer, the gear exporter (DEVLOG #146; desktop/ariatool.js): a separate program the app downloads (pinned)
  // and starts when asked; its file is the gear file above
  aria: {
    status: () => ipcRenderer.invoke('e7:aria', { op: 'status' }),
    install: () => ipcRenderer.invoke('e7:aria', { op: 'install' }),
    start: () => ipcRenderer.invoke('e7:aria', { op: 'start' }),
    remove: () => ipcRenderer.invoke('e7:aria', { op: 'remove' }),
    page: () => ipcRenderer.invoke('e7:aria', { op: 'page' }),
    onChanged: (cb) => ipcRenderer.on('e7:aria-changed', (_e, st) => cb(st)),
  },
  // Epic7Coach Tool, Windows gear scanner (pinned release in js/coachfile.js)
  coach: {
    status: () => ipcRenderer.invoke('e7:coach', { op: 'status' }),
    install: () => ipcRenderer.invoke('e7:coach', { op: 'install' }),
    start: () => ipcRenderer.invoke('e7:coach', { op: 'start' }),
    remove: () => ipcRenderer.invoke('e7:coach', { op: 'remove' }),
    page: () => ipcRenderer.invoke('e7:coach', { op: 'page' }),
    onChanged: (cb) => ipcRenderer.on('e7:coach-changed', (_e, st) => cb(st)),
  },
  // the Profile Card program (DEVLOG #154; desktop/profilecard.js): E7gear's separate program, downloaded (pinned)
  pcard: {
    status: () => ipcRenderer.invoke('e7:pcard', { op: 'status' }),
    install: () => ipcRenderer.invoke('e7:pcard', { op: 'install' }),
    start: () => ipcRenderer.invoke('e7:pcard', { op: 'start' }),
    cards: () => ipcRenderer.invoke('e7:pcard', { op: 'cards' }),
    remove: () => ipcRenderer.invoke('e7:pcard', { op: 'remove' }),
    page: () => ipcRenderer.invoke('e7:pcard', { op: 'page' }),
    site: () => ipcRenderer.invoke('e7:pcard', { op: 'site' }),
    onChanged: (cb) => ipcRenderer.on('e7:pcard-changed', (_e, st) => cb(st)),
  },
  // Epic7 Assist Bot (EAB v1.9.2, pelierze/EAB) & E7 Gear Planner (v3.10, Auto-Equip) (DEVLOG #156)
  eab: {
    status: () => ipcRenderer.invoke('e7:eab', { op: 'status' }),
    install: () => ipcRenderer.invoke('e7:eab', { op: 'install' }),
    start: () => ipcRenderer.invoke('e7:eab', { op: 'start' }),
    folder: () => ipcRenderer.invoke('e7:eab', { op: 'folder' }),
    remove: () => ipcRenderer.invoke('e7:eab', { op: 'remove' }),
    page: () => ipcRenderer.invoke('e7:eab', { op: 'page' }),
    onChanged: (cb) => ipcRenderer.on('e7:eab-changed', (_e, st) => cb(st)),
  },
  planner: {
    status: () => ipcRenderer.invoke('e7:planner', { op: 'status' }),
    install: () => ipcRenderer.invoke('e7:planner', { op: 'install' }),
    start: () => ipcRenderer.invoke('e7:planner', { op: 'start' }),
    folder: () => ipcRenderer.invoke('e7:planner', { op: 'folder' }),
    remove: () => ipcRenderer.invoke('e7:planner', { op: 'remove' }),
    page: () => ipcRenderer.invoke('e7:planner', { op: 'page' }),
    onChanged: (cb) => ipcRenderer.on('e7:planner-changed', (_e, st) => cb(st)),
  },
  // Idle Forge helper (DEVLOG #152; desktop/forgebot.js): one click at a time, at a place on the game picture
  forge: {
    status: () => ipcRenderer.invoke('e7:forge', { op: 'status' }),
    start: (stopKey) => ipcRenderer.invoke('e7:forge', { op: 'start', stopKey }),
    act: (step) => ipcRenderer.invoke('e7:forge', { op: 'act', fx: step.fx, fy: step.fy, button: step.button }),
    stop: () => ipcRenderer.invoke('e7:forge', { op: 'stop' }),
    onChanged: (cb) => ipcRenderer.on('e7:forge-changed', (_e, st) => cb(st)),
  },
  // Secret Shop refresher (DEVLOG #144; desktop/shopbot.js): the page asks, the main process runs the separate engine
  shop: {
    status: () => ipcRenderer.invoke('e7:shop', { op: 'status' }),
    install: () => ipcRenderer.invoke('e7:shop', { op: 'install' }),
    remove: () => ipcRenderer.invoke('e7:shop', { op: 'remove' }),
    start: (settings, opts) => ipcRenderer.invoke('e7:shop', { op: 'start', settings, dryRun: !!(opts && opts.dryRun) }),
    stop: () => ipcRenderer.invoke('e7:shop', { op: 'stop' }),
    open: () => ipcRenderer.invoke('e7:shop', { op: 'open' }),
    onChanged: (cb) => ipcRenderer.on('e7:shop-changed', (_e, st) => cb(st)),
  },
  onHotkey: (cb) => ipcRenderer.on('e7:hotkey', (_e, name, data) => cb(name, data)),
  // developer tool: automatic screenshots (game watcher only)
  dev: () => ipcRenderer.sendSync('e7:dev'),
  onDev: (cb) => ipcRenderer.on('e7:dev-changed', (_e, on) => cb(on)),
  saveDevShot: (dataUrl, meta) => ipcRenderer.send('e7:dev-shot', { dataUrl, meta }),
  onZoom: (cb) => ipcRenderer.on('e7:zoom-changed', (_e, z) => cb(z)),
  // picker page only
  sources: () => ipcRenderer.invoke('e7:sources'),
  choose: (choice) => ipcRenderer.send('e7:choose', choice),
});
