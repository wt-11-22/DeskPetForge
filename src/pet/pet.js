"use strict";

const { ipcRenderer } = require("electron");
const { evaluateAction, isActionFinished } = require("../core/actions");
const { tick, reactionFor, pickLine } = require("../core/behavior");
const { breathing, gazeTarget, smoothGaze, createFling, stepFling } = require("../core/procedural");

const PAD = 88;
const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const bubbleEl = document.getElementById("bubble");

let pet = null;
let settings = { focusMode: false, soundEnabled: false };
let image = null;
let imageKey = "";
let cursor = { x: 0, y: 0, speed: 0, idleMs: 0 };
let winPos = { x: 0, y: 0 };
let currentAction = null;
let particles = [];
let bubbleUntil = 0;
let dragging = false;
let dragMoved = false;
let dragStart = null;
let dragOffset = null;
let lastTick = performance.now();
let lastEventAt = { hover: 0, idle: 0, follow: 0, click: 0 };
let frameNo = 0;
let audioCtx = null;
let gaze = { tilt: 0, dx: 0, dy: 0, strength: 0 };
let fling = null;
let procFrame = { scaleX: 1, scaleY: 1, tilt: 0 };
let dragSamples = [];

function playSound(kind) {
  if (!settings.soundEnabled || !kind) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    const notes = { pop: [620, 880], bell: [740, 1100], purr: [260, 320], boop: [420, 300], yum: [520, 760] };
    const [a, b] = notes[kind] || notes.pop;
    osc.type = kind === "bell" ? "sine" : "triangle";
    osc.frequency.setValueAtTime(a, now);
    osc.frequency.exponentialRampToValueAtTime(b, now + 0.12);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.start(now); osc.stop(now + 0.24);
  } catch {}
}

function showBubble(text, ms = 3200) {
  if (!text || settings.focusMode || pet?.interactions?.showBubbles === false) return;
  bubbleEl.textContent = text;
  bubbleEl.hidden = false;
  const top = Math.max(4, PAD + (currentAction ? Math.min(0, evaluateAction(currentAction.def, 0).y) : 0) - 46);
  bubbleEl.style.top = `${top}px`;
  requestAnimationFrame(() => bubbleEl.classList.add("show"));
  bubbleUntil = performance.now() + ms;
}

function loadImage(dataUrl) {
  const key = dataUrl || "";
  if (key === imageKey && image) return;
  imageKey = key;
  if (!key) { image = null; drawOnce(); return; }
  image = new Image();
  image.onload = () => drawOnce();
  image.onerror = () => { image = null; drawOnce(); };
  image.src = dataUrl;
}

function getAction(id) {
  if (!pet || !Array.isArray(pet.actions)) return null;
  return pet.actions.find((a) => a.id === id) || null;
}

function playAction(id, bubbleText) {
  const def = getAction(id);
  if (!def) return false;
  currentAction = { def, startedAt: performance.now() };
  if (bubbleText) showBubble(bubbleText);
  if (def.bubble && !bubbleText) showBubble(def.bubble);
  playSound(def.sound);
  return true;
}

function spawnHearts(x, y) {
  for (let i = 0; i < 8; i++) {
    particles.push({
      x: x + (Math.random() - 0.5) * 26,
      y: y + (Math.random() - 0.5) * 16,
      vx: (Math.random() - 0.5) * 1.2,
      vy: -1.2 - Math.random() * 1.6,
      life: 1,
      size: 6 + Math.random() * 5,
      hue: i % 2 ? "#f472b6" : "#fb923c",
    });
  }
}

function drawHeart(x, y, size, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, size * 0.35);
  ctx.bezierCurveTo(-size, -size * 0.35, -size * 0.6, -size, 0, -size * 0.45);
  ctx.bezierCurveTo(size * 0.6, -size, size, -size * 0.35, 0, size * 0.35);
  ctx.fill();
  ctx.restore();
}

function drawOnce(now = performance.now()) {
  const w = canvas.width / (window.devicePixelRatio || 1);
  const h = canvas.height / (window.devicePixelRatio || 1);
  ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!pet) return;

  const progress = currentAction ? (now - currentAction.startedAt) / currentAction.def.duration : 0;
  const tr = currentAction
    ? evaluateAction(currentAction.def, progress)
    : { x: 0, y: 0, scale: 1, rotate: 0, opacity: pet.opacity ?? 1, flipX: false };
  const br = breathing(now, { amplitude: settings.procedural === false ? 0 : 0.035 });
  const sx = tr.scale * br.scaleX * (fling ? procFrame.scaleX : 1);
  const sy = tr.scale * br.scaleY * (fling ? procFrame.scaleY : 1);
  const rot = (tr.rotate || 0) + gaze.tilt + (fling ? procFrame.tilt : 0);
  const pw = pet.size.width;
  const ph = pet.size.height;
  const cx = w / 2 + tr.x + gaze.dx;
  const cy = h / 2 + tr.y + br.offsetY + gaze.dy;

  // 脚下的柔和投影，让宠物像贴纸一样浮在桌面上
  ctx.save();
  ctx.globalAlpha = 0.16 * tr.opacity;
  const shadow = ctx.createRadialGradient(cx, cy + ph / 2 + 4, 1, cx, cy + ph / 2 + 4, Math.max(18, pw * 0.36));
  shadow.addColorStop(0, "rgba(110, 70, 80, .75)");
  shadow.addColorStop(1, "rgba(110, 70, 80, 0)");
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ph / 2 + 4, Math.max(18, pw * 0.36), Math.max(6, ph * 0.09), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = tr.opacity;
  ctx.translate(cx, cy + ph / 2);
  ctx.rotate(rot * Math.PI / 180);
  ctx.scale((tr.flipX ? -1 : 1) * sx, sy);
  if (image && image.complete && image.naturalWidth > 0) {
    const ratio = Math.min(pw / image.naturalWidth, ph / image.naturalHeight);
    const dw = image.naturalWidth * ratio;
    const dh = image.naturalHeight * ratio;
    ctx.drawImage(image, -dw / 2, -dh, dw, dh);
  } else {
    ctx.fillStyle = "rgba(255, 178, 195, .9)";
    ctx.beginPath(); ctx.arc(0, -ph / 2, Math.min(pw, ph) / 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  for (const p of particles) drawHeart(p.x, p.y, p.size, p.hue, Math.max(0, p.life));
}

function loop(now) {
  const dt = Math.min(80, now - lastTick);
  lastTick = now;
  frameNo += 1;

  if (pet && imageKey) {
    const bounds = { x: winPos.x + PAD, y: winPos.y + PAD, width: pet.size.width, height: pet.size.height };
    const res = tick({
      pet, bounds, cursor, display: {
        x: screenInfo.x, y: screenInfo.y, width: screenInfo.width, height: screenInfo.height,
      },
      idleMs: cursor.idleMs, dt, focusMode: Boolean(settings.focusMode), seed: frameNo,
    });

    if (dragging && dragOffset) {
      const nx = cursor.x - dragOffset.x;
      const ny = cursor.y - dragOffset.y;
      if (Math.hypot(nx - winPos.x, ny - winPos.y) > 3) dragMoved = true;
      winPos = { x: nx, y: ny };
      ipcRenderer.send("pet:position", { id: pet.id, x: nx, y: ny });
    } else if (fling) {
      const f = stepFling(fling.state, dt);
      fling.state = f.state;
      winPos = { x: f.x, y: f.y };
      procFrame = { scaleX: f.scaleX, scaleY: f.scaleY, tilt: f.tilt };
      ipcRenderer.send("pet:position", { id: pet.id, x: f.x, y: f.y });
      if (f.landed) {
        ipcRenderer.send("pet:savePosition", { id: pet.id, x: f.x, y: f.y });
        fling = null;
        procFrame = { scaleX: 1, scaleY: 1, tilt: 0 };
      }
    } else if (Math.abs(res.x - bounds.x) > 0.15 || Math.abs(res.y - bounds.y) > 0.15) {
      const nx = res.x - PAD;
      const ny = res.y - PAD;
      winPos = { x: nx, y: ny };
      ipcRenderer.send("pet:position", { id: pet.id, x: nx, y: ny });
    }

    const center = { x: winPos.x + PAD + pet.size.width / 2, y: winPos.y + PAD + pet.size.height / 2 };
    gaze = smoothGaze(gaze, gazeTarget(cursor, center, Math.max(180, pet.interactions?.proximityRadius || 240)), dt);

    if (!fling) for (const ev of res.events) {
      const cooldown = ev.reason === "idle" ? 14000 : ev.reason === "follow" ? 1400 : 2600;
      if (now - (lastEventAt[ev.reason] || 0) > cooldown) {
        lastEventAt[ev.reason] = now;
        playAction(ev.actionId, ev.bubble);
      }
    }

    const hovering = cursor.speed > 0.2 &&
      cursor.x >= winPos.x + PAD && cursor.x <= winPos.x + PAD + pet.size.width &&
      cursor.y >= winPos.y + PAD && cursor.y <= winPos.y + PAD + pet.size.height;
    if (hovering && pet.interactions?.reactToHover && now - lastEventAt.hover > 3000) {
      lastEventAt.hover = now;
      const reaction = reactionFor(pet, "hover", frameNo);
      playAction(reaction.actionId, pet.interactions?.showBubbles ? reaction.bubble : "");
    }
  }

  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.04; p.life -= 0.018;
  }
  particles = particles.filter((p) => p.life > 0);

  if (bubbleUntil && now > bubbleUntil) {
    bubbleEl.classList.remove("show");
    bubbleUntil = 0;
    setTimeout(() => { if (!bubbleUntil) bubbleEl.hidden = true; }, 240);
  }
  if (currentAction && isActionFinished(currentAction.def, now - currentAction.startedAt)) {
    currentAction = null;
  }
  drawOnce(now);
  requestAnimationFrame(loop);
}

let screenInfo = { x: 0, y: 0, width: 1920, height: 1040 };

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}

function applyPet(nextPet, imageDataUrl, focus) {
  pet = nextPet;
  if (focus !== undefined) settings.focusMode = focus;
  resizeCanvas();
  loadImage(imageDataUrl || "");
  if (!currentAction) playAction("breathe");
}

ipcRenderer.on("pet:init", (event, payload) => {
  winPos = payload.winPos || { x: 100, y: 100 };
  applyPet(payload.pet, payload.imageDataUrl, payload.focusMode);
});
ipcRenderer.on("pet:update", (event, payload) => applyPet(payload.pet, payload.imageDataUrl, payload.focusMode));
ipcRenderer.on("settings:update", (event, next) => { settings = next; });
ipcRenderer.on("cursor:update", (event, payload) => {
  cursor = payload;
  if (payload.winPos) winPos = payload.winPos;
  if (payload.display) screenInfo = payload.display;
  if (dragging) {
    dragSamples.push({ x: cursor.x, y: cursor.y, t: performance.now() });
    if (dragSamples.length > 5) dragSamples.shift();
  }
});
ipcRenderer.on("pet:bubble", (event, { text }) => showBubble(text, 4200));
ipcRenderer.on("pet:command", (event, { kind }) => {
  if (!pet) return;
  const reaction = reactionFor(pet, kind, frameNo);
  playAction(reaction.actionId, reaction.bubble);
  spawnHearts(window.innerWidth / 2, window.innerHeight / 2 + pet.size.height / 2);
  ipcRenderer.send("pet:interact", { id: pet.id, kind });
});

canvas.addEventListener("mousedown", (e) => {
  if (!pet || settings.focusMode) return;
  const inPet = e.clientX >= PAD && e.clientX <= PAD + pet.size.width &&
    e.clientY >= PAD && e.clientY <= PAD + pet.size.height;
  if (!inPet) return;
  if (e.button === 2) {
    ipcRenderer.send("pet:menu", { id: pet.id, x: e.clientX, y: e.clientY });
    return;
  }
  dragging = true;
  dragMoved = false;
  dragStart = { x: e.clientX, y: e.clientY };
  dragOffset = { x: cursor.x - winPos.x, y: cursor.y - winPos.y };
});

window.addEventListener("mouseup", (e) => {
  if (!dragging || !pet) return;
  dragging = false;
  if (!dragMoved && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 6) {
    const reaction = reactionFor(pet, "click", frameNo);
    playAction(reaction.actionId, reaction.bubble);
    spawnHearts(e.clientX, e.clientY);
    ipcRenderer.send("pet:interact", { id: pet.id, kind: "click" });
    lastEventAt.click = performance.now();
  } else {
    const last = dragSamples[dragSamples.length - 1];
    const prev = dragSamples[Math.max(0, dragSamples.length - 3)];
    const span = last && prev ? Math.max(16, last.t - prev.t) : 100;
    const vx = last && prev ? (last.x - prev.x) / span : 0;
    const vy = last && prev ? (last.y - prev.y) / span : 0;
    if (pet.interactions?.physics !== false && Math.hypot(vx, vy) > 0.35) {
      const floorY = screenInfo.y + screenInfo.height - pet.size.height - PAD * 2 - 6;
      fling = createFling({
        x: winPos.x, y: winPos.y, vx, vy, floorY,
        minX: screenInfo.x - pet.size.width + 10,
        maxX: screenInfo.x + screenInfo.width - pet.size.width - 10,
      });
    } else {
      ipcRenderer.send("pet:savePosition", { id: pet.id, x: winPos.x, y: winPos.y });
    }
  }
  dragOffset = null;
  dragSamples = [];
});

canvas.addEventListener("dblclick", () => {
  if (pet) ipcRenderer.send("open:workshop", pet.id);
});

window.addEventListener("resize", resizeCanvas);
requestAnimationFrame(loop);
