const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (type, payload) => ipcRenderer.invoke('wordbook:' + type, payload);
function listen(type, callback) {
  ipcRenderer.on('wordbook:' + type, (_event, ...args) => callback(...args));
}
const bridge = {
  runtime: {
    sendMessage: value => invoke('message', value),
    onMessage: { addListener: callback => listen('event', callback) }
  },
  storage: {
    local: { get: keys => invoke('get-local', keys), set: values => invoke('set-local', values) },
    session: { get: keys => invoke('get-session', keys) },
    onChanged: { addListener: callback => listen('changed', callback) }
  },
  windows: { getCurrent: async () => ({ id: 'desktop' }) },
  permissions: {
    contains: permissions => invoke('permission', permissions),
    request: permissions => invoke('permission', permissions),
    onRemoved: { addListener: () => {} }
  },
  study: {
    file:(file,type)=>invoke('study-file',{path:webUtils.getPathForFile(file),type}),
    "prefs":v=>invoke('study-prefs',v),
    "list":v=>invoke('study-list',v),
    "lookup":v=>invoke('study-lookup',v),
    "save":v=>invoke('study-save',v),
    "grade":v=>invoke('study-grade',v),
    "export":v=>invoke('study-export',v),
    "commit-import":v=>invoke('study-commit-import',v),
    "ocr":v=>invoke('study-ocr',v),
    "ocr-cancel":v=>invoke('study-ocr-cancel',v),
    "reopen":v=>invoke('study-reopen',v),
    "online":v=>invoke('study-online',v)
  },
  desktop: {
    onInput: callback => listen('input', callback),
    getInput: () => invoke('input'),
    onStatus: callback => listen('status', callback),
    clipboardText: () => invoke('clipboard-text'),
    clipboardImage: () => invoke('clipboard-image'),
    capture: () => invoke('capture'),
    screenshot: () => invoke('screenshot'),
    recognize: bounds => invoke('recognize', bounds),
    dismiss: () => invoke('dismiss'),
    openVideo: url => invoke('video', url)
  }
};
if (location.protocol === 'file:') contextBridge.exposeInMainWorld('desktopBridge', bridge);
if (location.origin === 'https://www.youtube.com') {
  contextBridge.exposeInIsolatedWorld(999, 'desktopBridge', {
    runtime: bridge.runtime
  });
}
