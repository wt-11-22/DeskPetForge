"use strict";

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, dialog, globalShortcut } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { createStore } = require("./core/store");
const { makeIconPng } = require("./core/icon");
const { clamp } = require("./core/matting");

const PAD = 88; // 宠物窗口四周留白，容纳跳跃/气泡/旋转不裁切
const DATA_DIR = process.env.DESKPETFORGE_DATA
  ? path.resolve(process.env.DESKPETFORGE_DATA)
  : app.getPath("userData");

let store;
let tray = null;
let workshop = null;
const petWindows = new Map();
let lastCursor = null;
let idleMs = 0;
let lastReminderAt = new Map();
let cursorTimer = null;
let reminderTimer = null;

function icon() {
  return nativeImage.createFromBuffer(makeIconPng(64));
}

function displayWorkArea(point) {
  try {
    const display = screen.getDisplayMatching({ x: point.x, y: point.y, width: 1, height: 1 });
    if (display?.workArea?.width > 0) return display.workArea;
  } catch {}
  return screen.getPrimaryDisplay()?.workArea || { x: 0, y: 0, width: 1920, height: 1040 };
}

function defaultPosition(pet) {
  const area = displayWorkArea({ x: 400, y: 300 });
  const count = petWindows.size;
  return {
    x: Math.round(area.x + area.width - pet.size.width - PAD * 2 - 36 - count * 40),
    y: Math.round(area.y + area.height - pet.size.height - PAD * 2 - 70 - count * 24),
  };
}

function applyMouseMode(win, pet, settings) {
  const ignore = Boolean(settings.focusMode || pet.interactions?.clickThrough);
  win._lastIgnore = ignore;
  try {
    win.setIgnoreMouseEvents(ignore, { forward: true });
  } catch {}
  try {
    win.setAlwaysOnTop(pet.interactions?.alwaysOnTop !== false, "screen-saver");
  } catch {
    try { win.setAlwaysOnTop(pet.interactions?.alwaysOnTop !== false); } catch {}
  }
}

/** 宠物本体外（透明留白）点穿，本体上接鼠标；forward 保证视线跟随仍能收到移动事件。 */
function updateMousePass(win, pet, settings, cursor) {
  const [wx, wy] = win.getPosition();
  const inBody = cursor.x >= wx + PAD && cursor.x <= wx + PAD + pet.size.width &&
    cursor.y >= wy + PAD && cursor.y <= wy + PAD + pet.size.height;
  const ignore = Boolean(settings.focusMode || pet.interactions?.clickThrough || !inBody);
  if (win._lastIgnore === ignore) return;
  win._lastIgnore = ignore;
  try { win.setIgnoreMouseEvents(ignore, { forward: true }); } catch {}
}

function broadcastToPets(channel, payload) {
  for (const win of petWindows.values()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function sendSettings() {
  const { settings } = store.loadState();
  broadcastToPets("settings:update", settings);
}

function syncPet(pet) {
  const { settings } = store.loadState();
  let win = petWindows.get(pet.id);
  const width = Math.max(32, pet.size.width) + PAD * 2;
  const height = Math.max(32, pet.size.height) + PAD * 2;
  if (win && !win.isDestroyed()) {
    win.setSize(width, height);
    applyMouseMode(win, pet, settings);
    win.webContents.send("pet:update", {
      pet, imageDataUrl: store.readImageDataUrl(pet.imageFile), focusMode: settings.focusMode,
    });
    return win;
  }
  const pos = pet.position || defaultPosition(pet);
  win = new BrowserWindow({
    x: pos.x, y: pos.y, width, height,
    transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, hasShadow: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false },
  });
  win.loadFile(path.join(__dirname, "pet", "pet.html"));
  win.webContents.on("did-finish-load", () => {
    if (win.isDestroyed()) return;
    win.webContents.send("pet:init", {
      pet, imageDataUrl: store.readImageDataUrl(pet.imageFile), focusMode: settings.focusMode,
    });
  });
  applyMouseMode(win, pet, settings);
  petWindows.set(pet.id, win);
  return win;
}

function hideAllPets() {
  for (const win of petWindows.values()) if (!win.isDestroyed()) win.hide();
}

function showAllPets() {
  for (const win of petWindows.values()) if (!win.isDestroyed()) win.show();
}

function closePetWindow(id) {
  const win = petWindows.get(id);
  if (win && !win.isDestroyed()) win.close();
  petWindows.delete(id);
}

function rebuildTray() {
  if (tray && !tray.isDestroyed()) tray.destroy();
  const { pets, settings } = store.loadState();
  const petItems = pets.map((pet) => ({
    label: `${pet.name}${petWindows.has(pet.id) ? "" : "（隐藏）"}`,
    submenu: [
      { label: "显示 / 隐藏", click: () => {
        const win = petWindows.get(pet.id);
        if (!win || win.isDestroyed()) syncPet(pet);
        else if (win.isVisible()) win.hide(); else win.show();
        setTimeout(rebuildTray, 120);
      } },
      { label: "打开编辑", click: () => openWorkshop(pet.id) },
    ],
  }));
  const template = [
    { label: "打开桌宠工坊", click: () => openWorkshop() },
    { type: "separator" },
    { label: "显示全部宠物", click: showAllPets },
    { label: "隐藏全部宠物", click: hideAllPets },
    { label: "专注模式（宠物暂停互动）", type: "checkbox", checked: Boolean(settings.focusMode), click: () => {
      store.saveSettings({ focusMode: !store.loadState().settings.focusMode });
      sendSettings();
      rebuildTray();
    } },
    { label: "开机自动启动", type: "checkbox", checked: Boolean(settings.launchAtLogin), click: () => {
      const next = !store.loadState().settings.launchAtLogin;
      store.saveSettings({ launchAtLogin: next });
      try { app.setLoginItemSettings({ openAtLogin: next }); } catch {}
      rebuildTray();
    } },
    ...(petItems.length ? [{ type: "separator" }, { label: "我的宠物", submenu: petItems }] : []),
    { type: "separator" },
    { label: "退出桌宠工坊", click: () => app.quit() },
  ];
  tray = new Tray(icon());
  tray.setToolTip("桌宠工坊 DeskPetForge");
  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.on("double-click", () => openWorkshop());
}

function openWorkshop(petId = null) {
  if (workshop && !workshop.isDestroyed()) {
    if (workshop.isMinimized()) workshop.restore();
    workshop.show();
    workshop.focus();
    if (petId) workshop.webContents.send("workshop:selectPet", petId);
    return workshop;
  }
  workshop = new BrowserWindow({
    width: 1220, height: 820, minWidth: 920, minHeight: 640,
    title: "桌宠工坊 · DeskPetForge", icon: icon(),
    backgroundColor: "#f4f5f7",
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false },
  });
  workshop.loadFile(path.join(__dirname, "workshop", "workshop.html"));
  workshop.webContents.on("did-finish-load", () => {
    if (petId) workshop.webContents.send("workshop:selectPet", petId);
  });
  workshop.on("closed", () => { workshop = null; });
  return workshop;
}

function startLoops() {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = setInterval(() => {
    const cursor = screen.getCursorScreenPoint();
    const speed = lastCursor ? Math.hypot(cursor.x - lastCursor.x, cursor.y - lastCursor.y) : 0;
    if (speed > 0.4) idleMs = 0;
    else idleMs += 40;
    lastCursor = cursor;
    const display = displayWorkArea(cursor);
    const state = store.loadState();
    for (const [id, win] of petWindows.entries()) {
      if (win.isDestroyed()) continue;
      const pet = state.pets.find((p) => p.id === id);
      if (pet) updateMousePass(win, pet, state.settings, cursor);
      const [wx, wy] = win.getPosition();
      win.webContents.send("cursor:update", {
        x: cursor.x, y: cursor.y, speed, idleMs, winPos: { x: wx, y: wy }, display,
      });
    }
  }, 40);

  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = setInterval(() => {
    const { settings } = store.loadState();
    if (settings.focusMode || !petWindows.size) return;
    const now = Date.now();
    for (const item of settings.reminders || []) {
      if (!item.enabled || !item.minutes) continue;
      const last = lastReminderAt.get(item.id) || now;
      if (now - last >= item.minutes * 60 * 1000) {
        lastReminderAt.set(item.id, now);
        broadcastToPets("pet:bubble", { text: item.label });
      }
    }
  }, 15000);
}

/** 调用本地 Python + rembg(U2-Net) 做 AI 抠图；首个可用环境优先，缺依赖自动换下一个。 */
function runAiMatting(dataUrl, model = "u2net") {
  const custom = process.env.DESKPETFORGE_PYTHON;
  const candidates = custom ? [custom] : ["py -3.11", "py -3.12", "py -3.10", "python3", "python"];
  const script = path.join(__dirname, "..", "tools", "ai_matting.py");
  const payload = JSON.stringify({ image: dataUrl, model });

  return new Promise((resolve) => {
    const tryCandidate = (idx) => {
      if (idx >= candidates.length) {
        return resolve({ ok: false, error: "未找到带 rembg 的 Python 环境，已改用颜色去背" });
      }
      const [cmd, ...preArgs] = candidates[idx].trim().split(/\s+/);
      let child;
      try {
        child = spawn(cmd, [...preArgs, script], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
      } catch {
        return tryCandidate(idx + 1);
      }
      let out = "";
      let err = "";
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        finish({ ok: false, error: "AI 抠图超时（首次需下载约 176MB 模型）" });
      }, 300000);

      child.stdout.on("data", (d) => { out += d.toString(); });
      child.stderr.on("data", (d) => { err += d.toString(); });
      child.on("error", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        tryCandidate(idx + 1);
      });
      child.on("close", () => {
        if (settled) return;
        try {
          const parsed = JSON.parse(out.trim());
          const missingDep = /ModuleNotFoundError|No module named/i.test(parsed.error || "");
          if (parsed.ok || !missingDep || idx + 1 >= candidates.length) return finish(parsed);
          finish(null);
          tryCandidate(idx + 1);
        } catch {
          finish({ ok: false, error: (err || out).trim().slice(-300) || "AI 抠图进程未返回结果" });
        }
      });
      child.stdin.end(payload);
    };
    tryCandidate(0);
  });
}

function registerIpc() {
  ipcMain.handle("image:matting", async (_event, { dataUrl, model }) => runAiMatting(dataUrl, model));

  ipcMain.handle("state:get", () => {
    const state = store.loadState();
    const images = {};
    for (const pet of state.pets) images[pet.id] = store.readImageDataUrl(pet.imageFile);
    return { ...state, images };
  });

  ipcMain.handle("pet:save", (_event, { pet, imageDataUrl }) => {
    const result = { ...pet };
    if (imageDataUrl && imageDataUrl.startsWith("data:image/")) {
      const file = store.saveImage(result.id || `pet_${Date.now()}`, imageDataUrl);
      result.imageFile = file;
    }
    const saved = store.upsertPet(result);
    syncPet(saved);
    rebuildTray();
    return { pet: saved, imageDataUrl: store.readImageDataUrl(saved.imageFile) };
  });

  ipcMain.handle("pet:delete", (_event, id) => {
    closePetWindow(id);
    store.deletePet(id);
    rebuildTray();
    return store.loadState().pets;
  });

  ipcMain.handle("pet:visibility", (_event, { id, visible }) => {
    const pet = store.loadState().pets.find((p) => p.id === id);
    if (!pet) return false;
    const win = syncPet(pet);
    if (visible) win.show(); else win.hide();
    rebuildTray();
    return true;
  });

  ipcMain.handle("settings:save", (_event, patch) => {
    const settings = store.saveSettings(patch);
    if (patch.launchAtLogin !== undefined) {
      try { app.setLoginItemSettings({ openAtLogin: Boolean(patch.launchAtLogin) }); } catch {}
    }
    for (const pet of store.loadState().pets) {
      const win = petWindows.get(pet.id);
      if (win && !win.isDestroyed()) applyMouseMode(win, pet, settings);
    }
    sendSettings();
    rebuildTray();
    return settings;
  });

  ipcMain.handle("bundle:export", (_event, id) => store.exportBundle(id));
  ipcMain.handle("bundle:import", (_event, bundle) => {
    const pet = store.importBundle(bundle);
    syncPet(pet);
    rebuildTray();
    return { pet, imageDataUrl: store.readImageDataUrl(pet.imageFile) };
  });

  ipcMain.handle("dialog:saveBundle", async (_event, { content, defaultName }) => {
    if (workshop) workshop.focus();
    const res = await dialog.showSaveDialog({
      title: "导出桌宠分享包", defaultPath: defaultName || "pet.petforge.json",
      filters: [{ name: "桌宠工坊分享包", extensions: ["petforge.json", "json"] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, content, "utf-8");
    return true;
  });

  ipcMain.on("pet:position", (event, { id, x, y }) => {
    const win = petWindows.get(id);
    if (win && !win.isDestroyed()) win.setPosition(Math.round(x), Math.round(y));
  });

  ipcMain.on("pet:interact", (event, { id, kind }) => {
    const state = store.loadState();
    const pet = state.pets.find((p) => p.id === id);
    if (!pet) return;
    pet.stats = pet.stats || { affection: 0, meals: 0, interactions: 0 };
    pet.stats.interactions += 1;
    if (kind === "click" || kind === "pat") pet.stats.affection += 1;
    if (kind === "feed") { pet.stats.meals += 1; pet.stats.affection += 2; }
    store.upsertPet(pet);
    if (workshop && !workshop.isDestroyed()) workshop.webContents.send("workshop:stateChanged");
  });

  ipcMain.on("pet:savePosition", (event, { id, x, y }) => {
    const pet = store.loadState().pets.find((p) => p.id === id);
    if (!pet) return;
    pet.position = { x: Math.round(x), y: Math.round(y) };
    store.upsertPet(pet);
  });

  ipcMain.on("open:workshop", (event, id) => openWorkshop(id || null));

  ipcMain.on("pet:menu", (event, { id, x, y }) => {
    const pet = store.loadState().pets.find((p) => p.id === id);
    if (!pet) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    const template = [
      { label: "摸摸头", click: () => win?.webContents.send("pet:command", { kind: "click" }) },
      { label: "投喂小零食", click: () => win?.webContents.send("pet:command", { kind: "feed" }) },
      { type: "separator" },
      { label: "编辑这只宠物", click: () => openWorkshop(id) },
      { label: "打开桌宠工坊", click: () => openWorkshop() },
      { type: "separator" },
      { label: "隐藏这只宠物", click: () => {
        const p = petWindows.get(id);
        if (p && !p.isDestroyed()) p.hide();
        rebuildTray();
      } },
    ];
    Menu.buildFromTemplate(template).popup({ window: win, x, y });
  });

  ipcMain.on("app:quit", () => app.quit());
}

function registerShortcuts() {
  const register = (accelerator, fn) => {
    try { globalShortcut.register(accelerator, fn); } catch {}
  };
  register("Alt+F", () => {
    const next = !store.loadState().settings.focusMode;
    store.saveSettings({ focusMode: next });
    sendSettings();
    rebuildTray();
  });
  register("Alt+P", () => {
    const anyVisible = Array.from(petWindows.values()).some((w) => !w.isDestroyed() && w.isVisible());
    if (anyVisible) hideAllPets(); else showAllPets();
  });
  register("Alt+W", () => openWorkshop());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => openWorkshop());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    store = createStore(DATA_DIR);
    try { app.setLoginItemSettings({ openAtLogin: Boolean(store.loadState().settings.launchAtLogin) }); } catch {}
    registerIpc();
    registerShortcuts();
    for (const pet of store.loadState().pets) syncPet(pet);
    rebuildTray();
    startLoops();
    openWorkshop();
  });
}

app.on("window-all-closed", () => {
  // 宠物与托盘常驻，不因关闭工坊而退出
});

app.on("before-quit", () => {
  if (cursorTimer) clearInterval(cursorTimer);
  if (reminderTimer) clearInterval(reminderTimer);
  globalShortcut.unregisterAll();
  // 只保存宠物当前窗口位置，不覆盖宠物档案
  if (!store) return;
  const positions = {};
  for (const [id, win] of petWindows.entries()) {
    if (win && !win.isDestroyed()) {
      const [x, y] = win.getPosition();
      positions[id] = { x: clamp(x, -500, 8000), y: clamp(y, -500, 8000) };
    }
  }
  try { store.updatePositions(positions); } catch {}
});
