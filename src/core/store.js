"use strict";

/** 本地宠物档案、图片与设置持久化，全部落在本机，不联网。 */

const fs = require("node:fs");
const path = require("node:path");
const { makeDefaultPet, defaultSettings } = require("./presets");
const { normalizeAction } = require("./actions");

const DEBUG = Boolean(process.env.DESKPETFORGE_DEBUG);
function trace(op, extra = "") {
  if (!DEBUG) return;
  const stack = new Error().stack.split("\n").slice(2, 5).join(" | ");
  console.error(`[store] ${op} ${extra} :: ${stack}`);
}

function atomicWrite(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function createStore(dataDir) {
  const root = path.resolve(dataDir);
  const imagesDir = path.join(root, "images");
  const petsFile = path.join(root, "pets.json");
  const settingsFile = path.join(root, "settings.json");
  fs.mkdirSync(imagesDir, { recursive: true });

  const readJson = (file, fallback) => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf-8"));
    } catch {
      return fallback;
    }
  };

  const loadState = () => {
    const rawPets = readJson(petsFile, []);
    const pets = (Array.isArray(rawPets) ? rawPets : []).map((pet) =>
      makeDefaultPet({
        ...pet,
        size: pet.size,
        interactions: pet.interactions,
        lines: pet.lines,
        actions: Array.isArray(pet.actions)
          ? pet.actions.map((action) => normalizeAction(action))
          : undefined,
      }),
    );
    return { pets, settings: { ...defaultSettings(), ...readJson(settingsFile, {}) } };
  };

  const saveState = (state) => {
    trace("saveState", `pets=${state.pets.length}`);
    atomicWrite(petsFile, JSON.stringify(state.pets, null, 2));
    atomicWrite(settingsFile, JSON.stringify(state.settings, null, 2));
  };

  const upsertPet = (pet) => {
    const state = loadState();
    const normalized = makeDefaultPet({
      ...pet,
      actions: Array.isArray(pet.actions) ? pet.actions.map((a) => normalizeAction(a)) : undefined,
    });
    const idx = state.pets.findIndex((p) => p.id === normalized.id);
    if (idx >= 0) state.pets[idx] = normalized;
    else state.pets.push(normalized);
    trace("upsertPet", `${normalized.name} count=${state.pets.length}`);
    atomicWrite(petsFile, JSON.stringify(state.pets, null, 2));
    return normalized;
  };

  const deletePet = (id) => {
    const state = loadState();
    const target = state.pets.find((p) => p.id === id);
    state.pets = state.pets.filter((p) => p.id !== id);
    trace("deletePet", `${id} left=${state.pets.length}`);
    atomicWrite(petsFile, JSON.stringify(state.pets, null, 2));
    if (target && target.imageFile) {
      const img = path.join(imagesDir, path.basename(target.imageFile));
      try { fs.unlinkSync(img); } catch {}
    }
    return state.pets;
  };

  const saveSettings = (patch) => {
    const state = loadState();
    state.settings = { ...state.settings, ...patch };
    atomicWrite(settingsFile, JSON.stringify(state.settings, null, 2));
    return state.settings;
  };

  /** 接受 data:image/png;base64,...，保存为新文件并返回文件名 */
  const saveImage = (id, dataUrl) => {
    const match = /^data:image\/(png|jpeg|webp|gif);base64,(.+)$/i.exec(String(dataUrl || ""));
    if (!match) throw new Error("仅支持 PNG/JPEG/WebP/GIF 的 base64 图片");
    const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
    const file = `${String(id).replace(/[^a-zA-Z0-9_-]/g, "")}.${ext}`;
    atomicWrite(path.join(imagesDir, file), Buffer.from(match[2], "base64"));
    return file;
  };

  /** 仅更新宠物位置，不覆盖其他字段，避免退出时写入过期的空状态 */
  const updatePositions = (positions) => {
    const state = loadState();
    let changed = false;
    for (const pet of state.pets) {
      const pos = positions[pet.id];
      if (pos) { pet.position = pos; changed = true; }
    }
    if (changed) atomicWrite(petsFile, JSON.stringify(state.pets, null, 2));
    return state.pets.length;
  };

  const readImageDataUrl = (file) => {
    if (!file) return "";
    const safe = path.basename(file);
    const full = path.join(imagesDir, safe);
    if (!fs.existsSync(full)) return "";
    const ext = path.extname(safe).toLowerCase();
    const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg"
      : ext === ".webp" ? "image/webp"
      : ext === ".gif" ? "image/gif" : "image/png";
    return `data:${mime};base64,${fs.readFileSync(full).toString("base64")}`;
  };

  const exportBundle = (id) => {
    const state = loadState();
    const pet = state.pets.find((p) => p.id === id);
    if (!pet) throw new Error("宠物不存在");
    return {
      format: "deskpetforge-bundle",
      version: 1,
      exportedAt: new Date().toISOString(),
      pet,
      imageDataUrl: readImageDataUrl(pet.imageFile),
    };
  };

  const importBundle = (bundle) => {
    if (!bundle || bundle.format !== "deskpetforge-bundle" || !bundle.pet) {
      throw new Error("不是有效的桌宠工坊分享包");
    }
    const id = `pet_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const pet = makeDefaultPet({
      ...bundle.pet,
      id,
      name: `${bundle.pet.name || "宠物"} (导入)`,
      position: null,
      stats: { affection: 0, meals: 0, interactions: 0 },
    });
    if (bundle.imageDataUrl) pet.imageFile = saveImage(id, bundle.imageDataUrl);
    return upsertPet(pet);
  };

  return {
    root, imagesDir, loadState, saveState, upsertPet, deletePet, updatePositions,
    saveSettings, saveImage, readImageDataUrl, exportBundle, importBundle,
  };
}

module.exports = { createStore, atomicWrite };
