const { app, BrowserWindow, Menu, Tray, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeImage, net, screen, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pathToFileURL, fileURLToPath } = require('node:url');
const studyBridge = require('./study-bridge.cjs');
const hiddenQA = process.env.WORDCLICK_TEST_MODE==='1' && process.argv.some(v=>v.startsWith('--desktop-data='));
let canFetch=false;
const { createStore } = require('./store.cjs');

const ui = path.join(__dirname, 'ui');
const pages = new Set(['studio.html', 'lookup.html', 'library.html', 'review.html', 'words.html', 'history.html', 'contrast.html', 'capture.html']);
const dictionaryHosts = new Set(['freedictionaryapi.com', 'dict.youdao.com', 'api.mymemory.translated.net']);
const lookupShortcut = 'Alt+Shift+J';
const screenshotShortcut = 'Alt+Shift+K';
const run = promisify(execFile);
const windows = new Map();
const shots = new Map();
const events = new Set();
const resource = name => new URL(name, pathToFileURL(ui + path.sep)).href;
let local, session, worker, videoCode, mediaCode, videoCss, tray, lookup, input, ocr, captureWindow;
let acquiring = false;

app.setName('点词翻译');
const dataOverride = process.argv.find(value => value.startsWith('--desktop-data='));
const dataPath = dataOverride ? path.resolve(dataOverride.slice('--desktop-data='.length)) : path.join(app.getPath('appData'), 'WordClickStudioV2');
app.setPath('userData', dataPath);

function viewOf(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'file:') return '';
    const filename = fileURLToPath(parsed);
    const name = path.basename(filename);
    return path.dirname(filename) === ui && pages.has(name) ? name : '';
  } catch { return ''; }
}

function videoUrl(value) {
  try {
    const source = new URL(value);
    if (source.protocol !== 'https:' || source.username || source.password || source.port) return '';
    const id = source.hostname === 'youtu.be' ? source.pathname.slice(1) : ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(source.hostname)
      ? source.searchParams.get('v') || /^\/shorts\/([\w-]{11})\/?$/.exec(source.pathname)?.[1] : '';
    if (!/^[\w-]{11}$/.test(id || '')) return '';
    const url = new URL('https://www.youtube.com/watch');
    url.searchParams.set('v', id);
    const time = /^\d+s?$/.exec(source.searchParams.get('t') || '')?.[0];
    if (time) url.searchParams.set('t', time);
    if (/^#ytw-listen=[a-f0-9-]{36}$/.test(source.hash)) url.hash = source.hash;
    return url.href;
  } catch { return ''; }
}

function send(window, channel, ...values) {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('wordbook:' + channel, ...values);
}

function buildWindow(kind, options = {}) {
  const window = new BrowserWindow({
    show: false, title: '点词翻译', backgroundColor: '#fffaf2',
    ...options, webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, ...(hiddenQA ? {offscreen:true, backgroundThrottling:false} : {}),
      ...(kind === 'video' ? { partition: 'persist:desktop-youtube' } : {})
    }
  });
  const id = window.webContents.id;
  windows.set(id, { window, kind });
  window.on('closed', () => {
    windows.delete(id);
    shots.delete(id);
    if (lookup === window) lookup = undefined;
    if (captureWindow === window) captureWindow = undefined;
  });
  const web = window.webContents;
  if(hiddenQA){web.setAudioMuted(true);window.show=()=>{};window.focus=()=>{};}
  web.setWindowOpenHandler(({ url }) => {
    if (viewOf(url)) showPage(url);
    else if (videoUrl(url)) openVideo(url).catch(report);
    else if (kind === 'local' && /^https?:\/\//.test(url)) shell.openExternal(url).catch(report);
    return { action: 'deny' };
  });
  web.on('will-navigate', (event, url) => {
    if (kind === 'video' ? new URL(url).origin !== 'https://www.youtube.com' : !viewOf(url)) event.preventDefault();
  });
  if (kind === 'video') {
    web.on('dom-ready', () => {
      if (!videoUrl(web.getURL())) return;
      web.insertCSS(videoCss).catch(() => {});
      web.executeJavaScript(mediaCode).then(() => web.executeJavaScriptInIsolatedWorld(999, [{ code: videoCode }])).catch(report);
    });
  }
  return window;
}

function report(error) {
  if (lookup) send(lookup, 'status', error?.message || String(error));
}

function showPage(url) {
  const page = viewOf(url);
  if (!page || page === 'capture.html') return;
  const isLookup = page === 'studio.html';
  if (isLookup && lookup) {
    lookup.show();
    lookup.focus();
    return lookup;
  }
  const window = buildWindow('local', isLookup ? { width: 1170, height: 820, minWidth: 390, minHeight: 460, autoHideMenuBar:true }
    : { width: 1050, height: 780, minWidth: 550, minHeight: 400 });
  if (isLookup) lookup = window;
  window.once('ready-to-show', () => window.show());
  window.loadURL(url).catch(report);
  return window;
}

function showLookup(value) {
  input = value && { ...value, id: crypto.randomUUID() };
  const window = showPage(resource('studio.html'));
  send(window, 'input', input);
  return window;
}

async function openVideo(value, existing) {
  const url = videoUrl(value);
  if (!url) throw new Error('请输入有效的 YouTube 视频网址。');
  const window = existing || buildWindow('video', { width: 1220, height: 790, minWidth: 680 });
  window.show();
  try { await window.loadURL(url); }
  catch (error) {
    if (!existing && !window.isDestroyed()) window.close();
    throw new Error('YouTube 页面暂时无法打开。请检查网络后重试。', { cause: error });
  }
  return window;
}

function tab(window) {
  if (!window || window.isDestroyed()) throw new Error('窗口已关闭。');
  return { id: window.webContents.id, url: window.webContents.getURL(), windowId: window.id };
}

async function startWorker() {
  const broadcast = (area, changes) => {
    for (const { window, kind } of windows.values()) if (kind === 'local') send(window, 'changed', changes, area);
    for (const callback of events) callback(changes, area);
  };
  local = await createStore(path.join(dataPath, 'wordbook.json'), changes => broadcast('local', changes));
  session = await createStore(null, changes => broadcast('session', changes));
  const event = { addListener: () => {} };
  const tabs = {
    query: async () => [...windows.values()].map(entry => tab(entry.window)),
    get: async id => tab(windows.get(id)?.window),
    remove: async id => windows.get(id)?.window.close(),
    sendMessage: async (id, value) => send(windows.get(id)?.window, 'event', value),
    async create({ url }) {
      const window = url === 'about:blank' ? buildWindow('video', { width: 1220, height: 790 }) :
        viewOf(url) ? showPage(url) : await openVideo(url);
      return tab(window);
    },
    async update(id, changes) {
      const window = windows.get(id)?.window;
      tab(window);
      if (changes.url) await openVideo(changes.url, window);
      if (changes.active) { window.show(); window.focus(); }
      return tab(window);
    }
  };
  let listener;
  const context = vm.createContext({
    chrome: {
      runtime: { getURL: resource, onInstalled: event, onMessage: { addListener: handler => { listener = handler; } } },
      storage: { local, session, onChanged: { addListener: handler => events.add(handler) } },
      permissions: { contains: async ({ origins }) => origins.every(origin => origin === 'https://dict.youdao.com/*') },
      tabs, windows: { onRemoved: event }, contextMenus: { onClicked: event }
    },
    URL, URLSearchParams, AbortSignal, TextEncoder, crypto: globalThis.crypto,
    async fetch(target, options) {
      const url = new URL(target);
      if (url.protocol === 'file:' && /^word-relations\/[a-z]\.json$/.test(path.relative(ui, fileURLToPath(url)).replaceAll('\\', '/'))) {
        return new Response(await fs.readFile(fileURLToPath(url)), { status: 200 });
      }
      if (url.protocol !== 'https:' || !dictionaryHosts.has(url.hostname) || url.username || url.password || url.port) throw new Error('Network destination unavailable');
      if (!canFetch) throw new Error('默认离线；可在设置启用词典联网。');
      return net.fetch(url.href, { ...options, credentials: 'omit' });
    }
  });
  const filenames = ['dictionary.js', 'youdao-dictionary.js', 'review-target.js', 'web-selection.js', 'card-examples.js', 'wordbook-backup.js', 'worker.js'];
  for (const name of filenames) {
    const code = await fs.readFile(path.join(ui, name), 'utf8');
    vm.runInContext(name === 'worker.js' ? code.replace(/^importScripts\([^\n]*\);/, '') : code, context, { filename: name });
  }
  return (message, sender) => new Promise((resolve, reject) => {
    try {
      if (!listener(message, sender, resolve)) resolve({ ok: false, error: '此页面无法执行这项操作。' });
    } catch (error) { reject(error); }
  });
}

async function fromSelection() {
  if (process.platform !== 'win32') return '';
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'selection.ps1')], { windowsHide: true, timeout: 2200, encoding: 'utf8' });
    return JSON.parse(stdout.trim());
  } catch { return ''; }
}

async function lookupSelection() {
  if (acquiring) return;
  acquiring = true;
  try {
    const selection = await fromSelection();
    showLookup(selection || { message: '未能直接读取选区。复制文字后点「从剪贴板读词」，或用截图查词。' });
  } finally { acquiring = false; }
}

async function captureScreen() {
  if (captureWindow) { captureWindow.focus(); return; }
  if (acquiring) return;
  acquiring = true;
  try {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { width, height } = display.bounds;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
      width: Math.ceil(width * display.scaleFactor), height: Math.ceil(height * display.scaleFactor)
    } });
    const source = sources.find(item => item.display_id === String(display.id)) || (sources.length === 1 ? sources[0] : undefined);
    if (!source || source.thumbnail.isEmpty()) throw new Error('暂时无法截取这块屏幕。也可以把已有截图复制后识别。');
    captureWindow = buildWindow('capture', { ...display.bounds, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: false });
    shots.set(captureWindow.webContents.id, nativeImage.createFromBuffer(source.thumbnail.toPNG()));
    captureWindow.once('ready-to-show', () => captureWindow?.show());
    await captureWindow.loadURL(resource('capture.html'));
  } finally { acquiring = false; }
}

async function lookupImage(image){if(!image||image.isEmpty())return showLookup({message:'没有可识别的图片，受保护画面不支持。'});showLookup({imageData:image.toDataURL(),title:'框选截图'});}

async function bindIPC() {
  const bind = (type, action, allowed = ['local']) => ipcMain.handle('wordbook:' + type, (event, value) => {
    const entry = windows.get(event.sender.id);
    const url = event.senderFrame?.url || '';
    if (!entry || !allowed.includes(entry.kind) || event.senderFrame !== event.sender.mainFrame ||
      (entry.kind === 'video' ? !videoUrl(url) : !viewOf(url))) throw new Error('此页面没有权限执行该操作。');
    return action(entry, value, url);
  });
  await studyBridge.setup({bind,local,dataPath,allowNet:b=>{canFetch=b;}});
  bind('study-online',async({window},term)=>{if(!canFetch)throw Error('请先启用联网，仅发送所查词汇。');const value=await worker({type:'dictionary',term:String(term||'').slice(0,90),provider:'youdao'},{url:resource('lookup.html'),tab:tab(window)});if(value?.ok&&value.data?.entries?.length){const termKey=String(term||'').trim().toLowerCase();await local.set({['study-cache:'+termKey]:{items:value.data.entries.slice(0,16).map(s=>({text:s.text||'',zh:s.zh||'',part:s.part||'',source:s.source||'在线词典'})),date:new Date().toISOString()}});}return value;});
  bind('message', ({ window }, value, url) => worker(value, { url, tab: tab(window) }), ['local', 'video']);
  bind('get-local', (_, keys) => local.get(keys));
  bind('set-local', (_, values) => {
    const keys = Object.keys(values || {});
    if (!keys.every(key => ['appearance', 'fontScale', 'dictionaryProvider'].includes(key))) throw new Error('请从生词本编辑词卡。');
    return local.set(values);
  });
  bind('get-session', (_, keys) => session.get(keys));
  bind('permission', (_, value) => value?.origins?.every(origin => origin === 'https://dict.youdao.com/*') || false);
  bind('input', () => input);
  bind('clipboard-text', () => clipboard.readText().slice(0, 1000));
  bind('clipboard-image', () => lookupImage(clipboard.readImage()).catch(report));
  bind('capture', () => captureScreen().catch(report));
  bind('video', (_, url) => openVideo(url).then(() => true));
  bind('screenshot', ({ window }) => shots.get(window.webContents.id)?.toDataURL(), ['capture']);
  bind('dismiss', ({ window }) => window.close(), ['capture']);
  bind('recognize', ({ window }, bounds) => {
    const image = shots.get(window.webContents.id);
    if (!image || !Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error('无效的截图区域。');
    const size = image.getSize();
    const [left, top, right, bottom] = bounds;
    const x = Math.floor(left * size.width), y = Math.floor(top * size.height);
    const width = Math.min(size.width - x, Math.ceil((right - left) * size.width));
    const height = Math.min(size.height - y, Math.ceil((bottom - top) * size.height));
    if (width < 4 || height < 4) throw new Error('请框选一小段文字。');
    const selected = image.crop({ x, y, width, height });
    window.close();
    lookupImage(selected).catch(report);
    return true;
  }, ['capture']);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => showPage(resource('studio.html')));
  app.on('window-all-closed', () => {app.quit();});
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.whenReady().then(async () => {
    worker = await startWorker();
    mediaCode = await fs.readFile(path.join(ui, 'youtube-media.js'), 'utf8');
    videoCss = await fs.readFile(path.join(ui, 'captions.css'), 'utf8');
    const scripts = ['desktop-compat.js', 'theme.js', 'dictionary.js', 'review-target.js', 'lookup-card.js', 'caption-context.js', 'player.js'];
    videoCode = (await Promise.all(scripts.map(name => fs.readFile(path.join(ui, name), 'utf8')))).join('\n');
    await bindIPC();
    const menu = [
      { label: '查词', click: () => showPage(resource('studio.html')) },
      { label: '截图查词', click: () => captureScreen().catch(report) },
      { label: '学习工作台', click: () => showPage(resource('studio.html')) },
      { label: '退出', click: () => app.quit() }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: '字幕点词', submenu: menu },
      { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }
    ]));
    if(!hiddenQA){tray = new Tray(path.join(__dirname, 'icon.png'));
    tray.setToolTip('字幕点词桌面版');
    tray.setContextMenu(Menu.buildFromTemplate(menu));
    tray.on('click', () => showPage(resource('studio.html')));
    const unavailable = [
      [lookupShortcut, lookupSelection], [screenshotShortcut, () => captureScreen().catch(report)]
    ].filter(([shortcut, action]) => !globalShortcut.register(shortcut, action)).map(([shortcut]) => shortcut);
    if (unavailable.length) input = { message: `快捷键已被占用。仍可从窗口使用查词和截图按钮。(${unavailable.join('、')})` };}
    showPage(resource('studio.html'));
  }).catch(error => {
    if(hiddenQA)console.error(error);else dialog.showErrorBox('点词翻译启动失败', error.message);
    app.exit(1);
  });
}
