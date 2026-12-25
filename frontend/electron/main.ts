import { app, BrowserWindow, dialog, shell } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null;

// One PKPS window at a time: a second launch focuses the existing one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 3840,
    height: 2160,
    minWidth: 1280,
    minHeight: 800,
    // No title bar, but keep the native minimise / maximise / close buttons in the corner.
    titleBarStyle: 'hidden',
    // Transparent behind the buttons, so the space (or page) shows through and they read as part of the app.
    titleBarOverlay: { color: '#00000000', symbolColor: '#c9cdd6', height: 36 },
    backgroundColor: '#0a0b0d',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Links in notes open in the default browser, never as a new PKPS window or in place of the app.
  const openOutside = (url: string) => {
    if (/^(https?:|mailto:)/i.test(url)) void shell.openExternal(url);
  };
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (details) => {
    const { url } = details;
    if (url === mainWindow?.webContents.getURL()) return;
    if (process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL)) return;
    details.preventDefault();
    openOutside(url);
  });

  // The notebook blocks unload while a record has unsaved changes; ask before closing or reloading.
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    if (!mainWindow) return;
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['저장 안 하고 닫기', '계속 쓰기'],
      defaultId: 1,
      cancelId: 1,
      title: 'PKPS',
      message: '저장하지 않은 기록이 있어요.',
      detail: '지금 닫으면 쓰던 내용이 사라져요.',
    });
    if (choice === 0) event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
