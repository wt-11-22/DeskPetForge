"use strict";

const { ipcRenderer } = require("electron");
const { removeBackground, autoCrop, clamp } = require("../core/matting");
const { normalizeAction, EASINGS, TRIGGER_TYPES } = require("../core/actions");
const { PERSONALITIES } = require("../core/presets");

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const TRIGGER_LABELS = {
  manual: "仅手动播放", click: "点击宠物", hover: "鼠标靠近", proximity: "靠近范围",
  idle: "闲置久了", random: "随机触发", feed: "投喂时", greet: "启动时",
};

const S = {
  pets: [], settings: {}, images: {}, selectedId: null,
  tab: "create", previewMode: "result",
  source: null, sourceImg: null, processed: null, processedBase: null,
  aiResult: null, mattingEngine: "none", aiBusy: false,
  brushMode: "none", brushSize: 20, undoStack: [], painting: false,
  actionId: null, kfIndex: 0,
};

let toastTimer = null;
function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
}

async function refresh() {
  const state = await ipcRenderer.invoke("state:get");
  S.pets = state.pets;
  S.settings = state.settings;
  S.images = state.images;
  if (!S.selectedId || !S.pets.some((p) => p.id === S.selectedId)) {
    S.selectedId = state.settings.activePetId && S.pets.some((p) => p.id === state.settings.activePetId)
      ? state.settings.activePetId : (S.pets[0]?.id || null);
  }
  renderPetList();
  renderCreateForm();
  renderInteractPane();
  renderToolsPane();
  renderActionPane();
}

function selectedPet() {
  return S.pets.find((p) => p.id === S.selectedId) || null;
}

function petImageUrl(pet) {
  return (pet && S.images[pet.id]) || "";
}

function renderPetList() {
  $("#pet-count").textContent = `${S.pets.length} 只`;
  $("#pet-list").innerHTML = S.pets.map((p) => {
    const url = petImageUrl(p);
    const visible = !S.settings.hiddenPets?.includes(p.id);
    return `<div class="pet-card ${p.id === S.selectedId ? "active" : ""}" data-pet="${p.id}">
      <div class="pet-thumb">${url ? `<img src="${url}" alt="">` : "🐾"}</div>
      <div class="pet-info"><b>${esc(p.name)}</b><small>${PERSONALITIES[p.personality]?.label || "好奇宝宝"} · ${Math.round(p.size.width)}px</small></div>
      <button class="pet-eye" data-toggle-pet="${p.id}" title="${visible ? "隐藏" : "显示"}">${visible ? "◉" : "○"}</button>
      <button class="pet-del" data-delete-pet="${p.id}" title="删除宠物">×</button>
    </div>`;
  }).join("") || `<div class="side-empty">暂无桌宠<br>点击「新建宠物」上传图片创建</div>`;
}

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function renderCreateForm() {
  const pet = selectedPet();
  $("#pet-name-input").value = pet?.name || "我的桌宠";
  $("#opt-width").value = pet?.size?.width || 128;
  $("#opt-height").value = pet?.size?.height || 128;
  $("#width-val").textContent = `${$("#opt-width").value}px`;
  $("#height-val").textContent = `${$("#opt-height").value}px`;
  $("#opt-personality").innerHTML = Object.entries(PERSONALITIES)
    .map(([key, p]) => `<option value="${key}" ${pet?.personality === key ? "selected" : ""}>${p.label}</option>`).join("");
  renderPersonalityPills();
  updatePersonalityHint();
  if (!S.source && !S.processed) {
    const url = petImageUrl(pet);
    if (url) {
      const img = new Image();
      img.onload = () => {
        S.processed = imageDataFrom(img, 512);
        S.processedBase = S.processed;
        S.source = null;
        drawPreview();
      };
      img.src = url;
    } else {
      S.processed = null; S.source = null;
      drawPreview();
    }
  }
}

function renderPersonalityPills() {
  const current = $("#opt-personality").value;
  $("#personality-pills").innerHTML = Object.entries(PERSONALITIES)
    .map(([key, p]) => `<button type="button" class="personality-pill ${key === current ? "active" : ""}" data-personality="${key}">${p.label}</button>`).join("");
}

function updatePersonalityHint() {
  const p = PERSONALITIES[$("#opt-personality").value];
  $("#personality-hint").textContent = p?.description || "";
  renderPersonalityPills();
}

function imageDataFrom(img, maxSide = 640) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.height || img.naturalHeight));
  const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
}

function setMattingStatus(text) {
  const el = $("#matting-status");
  if (el) el.textContent = text;
}

function imageDataToDataUrl(item) {
  const c = document.createElement("canvas");
  c.width = item.width; c.height = item.height;
  c.getContext("2d").putImageData(new ImageData(item.data, item.width, item.height), 0, 0);
  return c.toDataURL("image/png");
}

function loadImageAsync(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片读取失败"));
    img.src = url;
  });
}

async function loadSourceFromUrl(url) {
  let img;
  try { img = await loadImageAsync(url); }
  catch { return toast("图片读取失败，请换一张试试"); }
  S.sourceImg = img;
  S.source = imageDataFrom(img, 1024);
  S.aiResult = null;
  $("#canvas-empty").hidden = true;
  $("#brush-tools").hidden = false;
  S.brushMode = "erase";
  $$("#brush-mode button").forEach((b) => b.classList.toggle("active", b.dataset.brush === "erase"));
  await runAiMatting();
}

/** 主路径：本地 AI 抠图（rembg/U2-Net）；失败时自动降级为颜色阈值去背。 */
async function runAiMatting() {
  if (!S.source || S.aiBusy) return;
  S.aiBusy = true;
  setMattingStatus("正在进行本地 AI 抠图…（首次使用需下载约 176MB 模型）");
  try {
    const res = await ipcRenderer.invoke("image:matting", { dataUrl: imageDataToDataUrl(S.source), model: "u2net" });
    if (res?.ok && res.image) {
      const img = await loadImageAsync(res.image);
      S.aiResult = imageDataFrom(img, 1024);
      S.mattingEngine = "ai";
      applyProcessed(S.aiResult);
      setMattingStatus(`AI 抠图完成（${res.engine}），可用画笔微调边缘`);
      toast("AI 抠图完成，已抠出主体，可用画笔微调");
    } else {
      S.aiResult = null;
      S.mattingEngine = "color";
      reprocess();
      setMattingStatus("AI 抠图不可用，已自动降级为颜色去背：" + (res?.error || "未知原因"));
      toast("AI 抠图不可用，已自动降级为颜色去背");
    }
  } catch (err) {
    S.aiResult = null;
    S.mattingEngine = "color";
    reprocess();
    setMattingStatus("AI 抠图失败，已自动降级为颜色去背：" + (err?.message || "未知原因"));
    toast("AI 抠图失败，已自动降级为颜色去背");
  } finally {
    S.aiBusy = false;
  }
}

function applyProcessed(item) {
  let out = { width: item.width, height: item.height, data: Uint8ClampedArray.from(item.data) };
  if ($("#opt-crop").checked) {
    const cropped = autoCrop(out.data, out.width, out.height, 6);
    out = { width: cropped.width, height: cropped.height, data: cropped.data };
  }
  S.processed = out;
  S.processedBase = { width: out.width, height: out.height, data: Uint8ClampedArray.from(out.data) };
  S.undoStack = [];
  drawPreview();
}

/** AI 结果优先；手动调节去背滑块或颜色去背时走纯像素算法兜底。 */
function reprocess() {
  if (!S.source) return;
  if (S.mattingEngine === "ai" && S.aiResult && $("#opt-matting").checked) {
    return applyProcessed(S.aiResult);
  }
  let out = { width: S.source.width, height: S.source.height, data: Uint8ClampedArray.from(S.source.data) };
  if ($("#opt-matting").checked) {
    const res = removeBackground(out.data, out.width, out.height, {
      tolerance: Number($("#opt-tolerance").value),
      feather: Number($("#opt-feather").value),
      force: $("#opt-force").checked,
    });
    out.data = res.data;
    toast(res.alreadyTransparent ? "检测到透明底，已保留原有透明区域" : `已去除 ${Math.round(res.removed / (out.width * out.height) * 100)}% 背景`);
  }
  S.mattingEngine = "color";
  applyProcessed(out);
}

function drawPreview() {
  const canvas = $("#preview-canvas");
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, canvas.width, canvas.height);
  const item = S.previewMode === "original" && S.source ? S.source : S.processed;
  if (!item) {
    $("#canvas-empty").hidden = false;
    return;
  }
  $("#canvas-empty").hidden = true;
  const off = document.createElement("canvas");
  off.width = item.width; off.height = item.height;
  off.getContext("2d").putImageData(new ImageData(item.data, item.width, item.height), 0, 0);
  const scale = Math.min((canvas.width - 24) / item.width, (canvas.height - 24) / item.height, 2);
  const dw = item.width * scale;
  const dh = item.height * scale;
  canvas._layout = { x: (canvas.width - dw) / 2, y: (canvas.height - dh) / 2, scale };
  c.drawImage(off, canvas._layout.x, canvas._layout.y, dw, dh);
}

function previewToProcessed(clientX, clientY) {
  const canvas = $("#preview-canvas");
  const rect = canvas.getBoundingClientRect();
  const layout = canvas._layout;
  if (!layout || !S.processed) return null;
  const x = (clientX - rect.left) * (canvas.width / rect.width);
  const y = (clientY - rect.top) * (canvas.height / rect.height);
  return {
    x: Math.round((x - layout.x) / layout.scale),
    y: Math.round((y - layout.y) / layout.scale),
  };
}

function pushUndo() {
  if (!S.processed) return;
  S.undoStack.push(Uint8ClampedArray.from(S.processed.data));
  if (S.undoStack.length > 15) S.undoStack.shift();
}

function paintAt(pt) {
  if (!pt || !S.processed) return;
  const { width, height, data } = S.processed;
  const r = S.brushSize / 2;
  const off = document.createElement("canvas");
  off.width = width; off.height = height;
  const c = off.getContext("2d");
  c.putImageData(new ImageData(data, width, height), 0, 0);
  c.save();
  c.beginPath();
  c.arc(pt.x, pt.y, r, 0, Math.PI * 2);
  c.clip();
  if (S.brushMode === "erase") {
    c.clearRect(pt.x - r, pt.y - r, r * 2, r * 2);
  } else if (S.brushMode === "restore" && S.processedBase) {
    const base = document.createElement("canvas");
    base.width = width; base.height = height;
    base.getContext("2d").putImageData(new ImageData(S.processedBase.data, width, height), 0, 0);
    c.drawImage(base, 0, 0);
  }
  c.restore();
  S.processed.data = c.getImageData(0, 0, width, height).data;
  drawPreview();
}

function renderInteractPane() {
  const pet = selectedPet();
  if (!pet) return;
  const opts = [
    ["enabled", "启用鼠标互动"], ["followCursor", "跟随鼠标慢慢移动"],
    ["reactToHover", "鼠标靠近时打招呼"], ["dodgeCursor", "胆小：靠近时躲开"],
    ["idleWander", "闲置时打盹 / 轻微游荡"], ["showBubbles", "显示气泡台词"],
    ["soundEnabled", "互动音效（轻柔合成）"], ["clickThrough", "点击穿透（不挡鼠标操作）"],
    ["alwaysOnTop", "始终显示在最上层"],
  ];
  $("#interact-switches").innerHTML = opts.map(([key, label]) =>
    `<label class="check-line" style="margin:7px 0"><input type="checkbox" data-interact="${key}" ${pet.interactions?.[key] ? "checked" : ""}> ${label}</label>`).join("");
  $("#opt-radius").value = pet.interactions?.proximityRadius ?? 150;
  $("#opt-keep").value = pet.interactions?.keepDistance ?? 56;
  $("#opt-opacity").value = Math.round((pet.opacity ?? 1) * 100);
  $("#radius-val").textContent = $("#opt-radius").value;
  $("#keep-val").textContent = $("#opt-keep").value;
  $("#opacity-val").textContent = `${$("#opt-opacity").value}%`;
  for (const key of ["hover", "click", "idle", "feed"]) {
    $(`#lines-${key}`).value = (pet.lines?.[key] || []).join("\n");
  }
  const s = pet.stats || {};
  $("#stats-strip").innerHTML = [
    ["亲密度", s.affection || 0], ["互动次数", s.interactions || 0], ["投喂次数", s.meals || 0],
  ].map(([label, val]) => `<div class="stat-pill"><b>${val}</b><span>${label}</span></div>`).join("");
}

function renderToolsPane() {
  $("#opt-autostart").checked = Boolean(S.settings.launchAtLogin);
  $("#focus-mode").checked = Boolean(S.settings.focusMode);
  $("#reminder-list").innerHTML = (S.settings.reminders || []).map((r, idx) =>
    `<div class="reminder-row" data-reminder="${idx}">
      <input type="checkbox" class="rem-en" ${r.enabled ? "checked" : ""}>
      <input type="text" class="rem-label" value="${esc(r.label)}">
      <input type="number" class="rem-min" min="1" max="480" value="${r.minutes}">
      <span>分钟</span>
      <button class="pet-del rem-del">×</button>
    </div>`).join("");
}

function currentActionDef() {
  const pet = selectedPet();
  if (!pet) return null;
  return pet.actions.find((a) => a.id === S.actionId) || pet.actions[0] || null;
}

function renderActionPane() {
  const pet = selectedPet();
  if (!pet) return;
  $("#action-list").innerHTML = pet.actions.map((a) =>
    `<button class="action-chip ${a.id === S.actionId ? "active" : ""}" data-action="${a.id}">${esc(a.name)}</button>`).join("");
  if (!pet.actions.some((a) => a.id === S.actionId)) S.actionId = pet.actions[0]?.id || null;
  const def = currentActionDef();
  if (!def) { $("#action-editor").hidden = true; return; }
  $("#action-editor").hidden = false;
  $("#act-name").value = def.name;
  $("#act-duration").value = def.duration;
  $("#act-easing").innerHTML = EASINGS.map((e) => `<option value="${e}" ${def.easing === e ? "selected" : ""}>${e}</option>`).join("");
  $("#act-trigger").innerHTML = TRIGGER_TYPES.map((t) => `<option value="${t}" ${def.trigger?.type === t ? "selected" : ""}>${TRIGGER_LABELS[t]}</option>`).join("");
  $("#act-sound").value = def.sound || "";
  $("#act-loop").checked = Boolean(def.loop);
  $("#act-bubble").value = def.bubble || "";
  $("#action-preview-name").textContent = `${def.name} · ${def.duration}ms`;
  S.kfIndex = clamp(S.kfIndex, 0, def.keyframes.length - 1);
  renderTimeline();
  renderKeyframeEditor();
}

function renderTimeline() {
  const def = currentActionDef();
  if (!def) return;
  $("#timeline").innerHTML = def.keyframes.map((kf, i) =>
    `<div class="kf-dot ${i === S.kfIndex ? "active" : ""}" data-kf="${i}" style="left:${Math.round(8 + kf.t * 84)}%" title="关键帧 ${i + 1} (${Math.round(kf.t * 100)}%)"></div>`).join("");
}

function renderKeyframeEditor() {
  const def = currentActionDef();
  const kf = def?.keyframes[S.kfIndex];
  if (!kf) return;
  $("#kf-t").value = kf.t;
  $("#kf-t-val").textContent = `${Math.round(kf.t * 100)}%`;
  $("#kf-x").value = kf.x; $("#kf-y").value = kf.y;
  $("#kf-scale").value = kf.scale; $("#kf-rotate").value = kf.rotate;
  $("#kf-opacity").value = kf.opacity; $("#kf-flip").checked = Boolean(kf.flipX);
}

function collectAction() {
  const def = currentActionDef();
  if (!def) return null;
  return normalizeAction({
    ...def,
    name: $("#act-name").value.trim() || def.name,
    duration: Number($("#act-duration").value) || def.duration,
    easing: $("#act-easing").value,
    bubble: $("#act-bubble").value.trim(),
    sound: $("#act-sound").value,
    loop: $("#act-loop").checked,
    trigger: { type: $("#act-trigger").value, value: def.trigger?.value || 0 },
    keyframes: def.keyframes,
  });
}

function actionPreviewLoop(now) {
  const canvas = $("#action-canvas");
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, canvas.width, canvas.height);
  const pet = selectedPet();
  const def = currentActionDef();
  if (pet && def) {
    const tr = evaluateActionForPreview(def, now);
    const url = petImageUrl(pet);
    if (url && previewImg.src !== url) previewImg.src = url;
    const size = 92;
    c.save();
    c.translate(canvas.width / 2 + tr.x, canvas.height / 2 + tr.y + size / 2);
    c.rotate(tr.rotate * Math.PI / 180);
    c.scale((tr.flipX ? -1 : 1) * tr.scale, tr.scale);
    c.globalAlpha = tr.opacity;
    if (previewImg.complete && previewImg.naturalWidth) {
      const ratio = Math.min(size / previewImg.naturalWidth, size / previewImg.naturalHeight);
      c.drawImage(previewImg, -previewImg.naturalWidth * ratio / 2, -previewImg.naturalHeight * ratio,
        previewImg.naturalWidth * ratio, previewImg.naturalHeight * ratio);
    }
    c.restore();
  }
  requestAnimationFrame(actionPreviewLoop);
}
const previewImg = new Image();
const { evaluateAction: evaluateActionForPreview } = require("../core/actions");

function bind() {
  $("#main-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    S.tab = btn.dataset.tab;
    $$(".tab").forEach((b) => b.classList.toggle("active", b === btn));
    $$(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `pane-${S.tab}`));
  });

  $("#pet-list").addEventListener("click", async (e) => {
    const eye = e.target.closest("[data-toggle-pet]");
    if (eye) {
      const id = eye.dataset.togglePet;
      const hidden = new Set(S.settings.hiddenPets || []);
      const willHide = !hidden.has(id);
      if (willHide) hidden.add(id); else hidden.delete(id);
      await ipcRenderer.invoke("pet:visibility", { id, visible: !willHide });
      S.settings = await ipcRenderer.invoke("settings:save", { hiddenPets: Array.from(hidden) });
      return renderPetList();
    }
    const del = e.target.closest("[data-delete-pet]");
    if (del) {
      const id = del.dataset.deletePet;
      const pet = S.pets.find((p) => p.id === id);
      if (!confirm(`确定删除「${pet?.name || "宠物"}」吗？`)) return;
      S.pets = await ipcRenderer.invoke("pet:delete", id);
      S.selectedId = S.pets[0]?.id || null;
      S.source = null; S.processed = null; S.aiResult = null; S.mattingEngine = "none";
      setMattingStatus("上传图片后自动在本地进行 AI 抠图");
      return refresh();
    }
    const card = e.target.closest("[data-pet]");
    if (card) {
      S.selectedId = card.dataset.pet;
      S.source = null; S.sourceImg = null; S.processed = null; S.aiResult = null; S.mattingEngine = "none"; S.actionId = null;
      setMattingStatus("上传图片后自动在本地进行 AI 抠图");
      await ipcRenderer.invoke("settings:save", { activePetId: S.selectedId });
      refresh();
    }
  });

  $("#btn-new-pet").addEventListener("click", () => {
    S.selectedId = null; S.source = null; S.sourceImg = null; S.processed = null; S.aiResult = null; S.mattingEngine = "none"; S.actionId = null;
    setMattingStatus("上传图片后自动在本地进行 AI 抠图");
    $("#pet-name-input").value = "我的新桌宠";
    $("#opt-width").value = 140; $("#opt-height").value = 140;
    $("#width-val").textContent = "140px"; $("#height-val").textContent = "140px";
    $("#canvas-empty").hidden = false;
    $("#brush-tools").hidden = true;
    drawPreview();
    $("#file-image").click();
  });

  const zone = $("#upload-zone");
  zone.addEventListener("click", () => $("#file-image").click());
  $("#btn-choose-image").addEventListener("click", (e) => {
    e.stopPropagation();
    $("#file-image").click();
  });
  zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("dragover"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault(); zone.classList.remove("dragover");
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  });
  $("#file-image").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = "";
  });
  document.addEventListener("paste", (e) => {
    if (S.tab !== "create") return;
    const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith("image/"));
    if (item) handleFile(item.getAsFile());
  });

  $("#personality-pills").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-personality]");
    if (!btn) return;
    $("#opt-personality").value = btn.dataset.personality;
    updatePersonalityHint();
  });

  $("#preview-mode").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mode]");
    if (!btn) return;
    S.previewMode = btn.dataset.mode;
    $$("#preview-mode button").forEach((b) => b.classList.toggle("active", b === btn));
    drawPreview();
  });

  for (const id of ["opt-matting", "opt-tolerance", "opt-feather", "opt-crop", "opt-force"]) {
    $(`#${id}`).addEventListener("input", () => {
      $("#tolerance-val").textContent = $("#opt-tolerance").value;
      $("#feather-val").textContent = $("#opt-feather").value;
      if (S.source) {
        if (["opt-tolerance", "opt-feather", "opt-force", "opt-matting"].includes(id)) {
          S.mattingEngine = "color";
          setMattingStatus("颜色去背（手动调整强度）；点「AI 重新抠图」可切回 AI");
        }
        reprocess();
      }
    });
  }
  $("#opt-width").addEventListener("input", () => {
    $("#width-val").textContent = `${$("#opt-width").value}px`;
    if ($("#opt-lock").checked && S.processed) {
      const ratio = S.processed.height / Math.max(1, S.processed.width);
      const h = Math.round(clamp(Number($("#opt-width").value) * ratio, 24, 400));
      $("#opt-height").value = h; $("#height-val").textContent = `${h}px`;
    }
  });
  $("#opt-height").addEventListener("input", () => {
    $("#height-val").textContent = `${$("#opt-height").value}px`;
    if ($("#opt-lock").checked && S.processed) {
      const ratio = S.processed.width / Math.max(1, S.processed.height);
      const w = Math.round(clamp(Number($("#opt-height").value) * ratio, 24, 400));
      $("#opt-width").value = w; $("#width-val").textContent = `${w}px`;
    }
  });
  $("#opt-personality").addEventListener("change", updatePersonalityHint);

  $("#brush-mode").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-brush]");
    if (!btn) return;
    S.brushMode = btn.dataset.brush;
    $$("#brush-mode button").forEach((b) => b.classList.toggle("active", b === btn));
  });
  $("#brush-size").addEventListener("input", () => {
    S.brushSize = Number($("#brush-size").value);
    $("#brush-size-val").textContent = S.brushSize;
  });
  $("#btn-undo").addEventListener("click", () => {
    const prev = S.undoStack.pop();
    if (!prev || !S.processed) return;
    S.processed.data = prev;
    drawPreview();
  });
  $("#btn-ai-matting").addEventListener("click", () => runAiMatting());
  $("#btn-reset-image").addEventListener("click", () => {
    if (!S.processedBase) return;
    S.processed = { width: S.processedBase.width, height: S.processedBase.height, data: Uint8ClampedArray.from(S.processedBase.data) };
    S.undoStack = [];
    drawPreview();
  });

  const pc = $("#preview-canvas");
  pc.addEventListener("mousedown", (e) => {
    if (S.brushMode === "none" || !S.processed) return;
    pushUndo();
    S.painting = true;
    paintAt(previewToProcessed(e.clientX, e.clientY));
  });
  pc.addEventListener("mousemove", (e) => {
    if (S.painting) paintAt(previewToProcessed(e.clientX, e.clientY));
  });
  window.addEventListener("mouseup", () => { S.painting = false; });

  $("#btn-save-pet").addEventListener("click", savePet);
  $("#btn-feed").addEventListener("click", async () => {
    const pet = selectedPet();
    if (!pet) return toast("请先选择或保存宠物");
    pet.stats = pet.stats || { affection: 0, meals: 0, interactions: 0 };
    pet.stats.meals += 1; pet.stats.affection += 2;
    await ipcRenderer.invoke("pet:save", { pet });
    refresh(); toast("投喂成功，亲密度 +2");
  });

  $("#btn-save-interact").addEventListener("click", async () => {
    const pet = selectedPet();
    if (!pet) return;
    pet.interactions = { ...pet.interactions };
    $$("[data-interact]").forEach((el) => { pet.interactions[el.dataset.interact] = el.checked; });
    pet.interactions.proximityRadius = Number($("#opt-radius").value);
    pet.interactions.keepDistance = Number($("#opt-keep").value);
    pet.opacity = Number($("#opt-opacity").value) / 100;
    await ipcRenderer.invoke("pet:save", { pet });
    refresh(); toast("互动设置已生效");
  });
  $("#btn-save-lines").addEventListener("click", async () => {
    const pet = selectedPet();
    if (!pet) return;
    pet.lines = {};
    for (const key of ["hover", "click", "idle", "feed"]) {
      pet.lines[key] = $(`#lines-${key}`).value.split("\n").map((s) => s.trim()).filter(Boolean);
    }
    await ipcRenderer.invoke("pet:save", { pet });
    refresh(); toast("台词已保存");
  });

  $("#btn-add-reminder").addEventListener("click", async () => {
    const reminders = [...(S.settings.reminders || []), { id: `rem_${Date.now()}`, label: "该休息一下啦~", minutes: 45, enabled: true }];
    S.settings = await ipcRenderer.invoke("settings:save", { reminders });
    renderToolsPane();
  });
  $("#reminder-list").addEventListener("click", async (e) => {
    if (!e.target.closest(".rem-del")) return;
    const idx = Number(e.target.closest("[data-reminder]").dataset.reminder);
    const reminders = (S.settings.reminders || []).filter((_, i) => i !== idx);
    S.settings = await ipcRenderer.invoke("settings:save", { reminders });
    renderToolsPane();
  });
  $("#reminder-list").addEventListener("change", async () => {
    const reminders = $$("[data-reminder]").map((row, idx) => ({
      ...(S.settings.reminders || [])[idx],
      enabled: row.querySelector(".rem-en").checked,
      label: row.querySelector(".rem-label").value,
      minutes: Math.max(1, Number(row.querySelector(".rem-min").value) || 30),
    }));
    S.settings = await ipcRenderer.invoke("settings:save", { reminders });
  });
  $("#opt-autostart").addEventListener("change", async (e) => {
    S.settings = await ipcRenderer.invoke("settings:save", { launchAtLogin: e.target.checked });
    toast("开机启动设置已保存");
  });
  $("#focus-mode").addEventListener("change", async (e) => {
    S.settings = await ipcRenderer.invoke("settings:save", { focusMode: e.target.checked });
    toast(e.target.checked ? "已开启专注模式，宠物暂停互动" : "已恢复宠物互动");
  });
  $("#btn-export").addEventListener("click", async () => {
    const pet = selectedPet();
    if (!pet) return;
    const bundle = await ipcRenderer.invoke("bundle:export", pet.id);
    await ipcRenderer.invoke("dialog:saveBundle", {
      content: JSON.stringify(bundle, null, 2),
      defaultName: `${pet.name}.petforge.json`,
    });
    toast("分享包已导出");
  });
  $("#btn-import").addEventListener("click", async () => {
    const res = await dialogOpenJson();
    if (!res) return;
    try {
      await ipcRenderer.invoke("bundle:import", JSON.parse(res));
      await refresh(); toast("宠物导入成功");
    } catch (err) { toast(`导入失败：${err.message}`); }
  });
  $("#btn-quit").addEventListener("click", () => ipcRenderer.send("app:quit"));
  $("#theme-toggle").addEventListener("click", async () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    S.settings = await ipcRenderer.invoke("settings:save", { theme: next });
  });
  $("#btn-help").addEventListener("click", () => {
    alert("桌宠工坊 · 使用说明\n\n1. 拖入 / 粘贴自己的图片 → 自动去背 → 点击「保存到桌面」生成宠物。\n2. 去背不干净时，可用预览下方的「擦除多余 / 恢复画面」画笔微调。\n3. 宠物支持跟随鼠标、靠近打招呼；单击互动、拖动换位、右键菜单、双击编辑。\n4. 「动作编辑」可自定义关键帧、缓动、触发条件与气泡台词。\n5. 快捷键：Alt+F 专注模式，Alt+P 显示/隐藏，Alt+W 打开工坊。\n6. 图片仅在本机处理，不会上传；可在「工具与设置」导出分享包。");
  });

  $("#action-list").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    S.actionId = btn.dataset.action; S.kfIndex = 0;
    renderActionPane();
  });
  $("#btn-new-action").addEventListener("click", async () => {
    const pet = selectedPet();
    if (!pet) return toast("先创建宠物");
    const id = `custom_${Date.now().toString(36)}`;
    pet.actions.push(normalizeAction({
      id, name: "自定义动作", duration: 800,
      keyframes: [{ t: 0, y: 0, scale: 1 }, { t: 0.5, y: -24, scale: 1.08 }, { t: 1, y: 0, scale: 1 }],
    }));
    S.actionId = id; S.kfIndex = 0;
    await ipcRenderer.invoke("pet:save", { pet });
    refresh(); toast("已添加新动作，编辑后记得保存");
  });
  $("#timeline").addEventListener("click", (e) => {
    const dot = e.target.closest("[data-kf]");
    if (!dot) return;
    S.kfIndex = Number(dot.dataset.kf);
    renderTimeline(); renderKeyframeEditor();
  });
  $("#btn-add-kf").addEventListener("click", () => {
    const def = collectAction();
    if (!def) return;
    const kfs = def.keyframes;
    const t = clamp(S.kfIndex < kfs.length - 1 ? (kfs[S.kfIndex].t + kfs[S.kfIndex + 1].t) / 2 : 1, 0, 1);
    kfs.push({ ...kfs[S.kfIndex], t: Number(t.toFixed(2)) });
    kfs.sort((a, b) => a.t - b.t);
    S.actionId = def.id; S.kfIndex = kfs.findIndex((k) => Math.abs(k.t - t) < 0.001);
    selectedPet().actions = selectedPet().actions.map((a) => a.id === def.id ? def : a);
    renderActionPane();
  });
  $("#btn-del-kf").addEventListener("click", () => {
    const def = collectAction();
    if (!def || def.keyframes.length <= 2) return toast("至少保留 2 个关键帧");
    def.keyframes.splice(S.kfIndex, 1);
    S.kfIndex = Math.max(0, S.kfIndex - 1);
    selectedPet().actions = selectedPet().actions.map((a) => a.id === def.id ? def : a);
    renderActionPane();
  });
  for (const field of ["t", "x", "y", "scale", "rotate", "opacity", "flip"]) {
    $(`#kf-${field}`).addEventListener("input", () => {
      const def = collectAction();
      const kf = def?.keyframes[S.kfIndex];
      if (!kf) return;
      kf.t = clamp(Number($("#kf-t").value), 0, 1);
      kf.x = Number($("#kf-x").value) || 0;
      kf.y = Number($("#kf-y").value) || 0;
      kf.scale = clamp(Number($("#kf-scale").value) || 1, 0.05, 4);
      kf.rotate = Number($("#kf-rotate").value) || 0;
      kf.opacity = clamp(Number($("#kf-opacity").value), 0, 1);
      kf.flipX = $("#kf-flip").checked;
      def.keyframes.sort((a, b) => a.t - b.t);
      S.kfIndex = def.keyframes.indexOf(kf);
      selectedPet().actions = selectedPet().actions.map((a) => a.id === def.id ? def : a);
      $("#kf-t-val").textContent = `${Math.round(kf.t * 100)}%`;
      renderTimeline();
    });
  }
  $("#btn-save-action").addEventListener("click", async () => {
    const def = collectAction();
    const pet = selectedPet();
    if (!def || !pet) return;
    pet.actions = pet.actions.map((a) => a.id === def.id ? def : a);
    await ipcRenderer.invoke("pet:save", { pet });
    refresh(); toast("动作已保存并应用到桌面宠物");
  });

  ipcRenderer.on("workshop:selectPet", (event, id) => {
    S.selectedId = id; S.source = null; S.processed = null; S.aiResult = null; S.mattingEngine = "none"; S.actionId = null;
    setMattingStatus("上传图片后自动在本地进行 AI 抠图");
    refresh();
  });
  ipcRenderer.on("workshop:stateChanged", async () => {
    const state = await ipcRenderer.invoke("state:get");
    S.pets = state.pets;
    S.settings = state.settings;
    S.images = state.images;
    renderPetList();
    renderInteractPane();
  });
}

function handleFile(file) {
  if (!file || !file.type.startsWith("image/")) return toast("请选择图片文件");
  const reader = new FileReader();
  reader.onload = () => {
    if (!selectedPet()) $("#pet-name-input").value = file.name.replace(/\.[^.]+$/, "").slice(0, 24);
    loadSourceFromUrl(String(reader.result));
  };
  reader.readAsDataURL(file);
}

async function savePet() {
  const existing = selectedPet();
  const id = existing?.id || `pet_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const width = clamp(Number($("#opt-width").value) || 128, 24, 400);
  const height = clamp(Number($("#opt-height").value) || 128, 24, 400);
  const pet = existing ? {
    ...existing,
    name: $("#pet-name-input").value.trim() || "我的桌宠",
    size: { width, height },
    personality: $("#opt-personality").value,
  } : {
    id,
    name: $("#pet-name-input").value.trim() || "我的桌宠",
    size: { width, height },
    personality: $("#opt-personality").value,
  };
  let imageDataUrl = "";
  const exportItem = S.previewMode === "original" && S.source ? S.source : S.processed;
  if (exportItem) {
    const c = document.createElement("canvas");
    c.width = exportItem.width; c.height = exportItem.height;
    c.getContext("2d").putImageData(new ImageData(exportItem.data, exportItem.width, exportItem.height), 0, 0);
    imageDataUrl = c.toDataURL("image/png");
  }
  if (!imageDataUrl && !existing?.imageFile) {
    return toast("请先放入一张图片~");
  }
  const saved = await ipcRenderer.invoke("pet:save", { pet, imageDataUrl });
  S.selectedId = saved.pet.id;
  await ipcRenderer.invoke("settings:save", { activePetId: S.selectedId });
  await refresh();
  toast("宠物已保存到桌面");
}

async function dialogOpenJson() {
  const { dialog } = require("electron");
  const res = await dialog.showOpenDialog({ title: "选择分享包", filters: [{ name: "桌宠分享包", extensions: ["json"] }], properties: ["openFile"] });
  if (res.canceled || !res.filePaths.length) return null;
  return require("node:fs").readFileSync(res.filePaths[0], "utf-8");
}

document.documentElement.dataset.theme = "light";
bind();
refresh().then(() => {
  if (S.settings?.theme) document.documentElement.dataset.theme = S.settings.theme;
});
requestAnimationFrame(actionPreviewLoop);
