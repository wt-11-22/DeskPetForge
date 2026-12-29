"use strict";

/** 鼠标互动行为模型：纯函数逐帧计算移动与事件，便于测试与双端复用。 */

const { clamp } = require("./matting");
const { PERSONALITIES, DEFAULT_LINES, DEFAULT_INTERACTIONS } = require("./presets");

function pickLine(lines, key, seed) {
  const pool = lines && Array.isArray(lines[key]) && lines[key].length ? lines[key] : DEFAULT_LINES[key] || [];
  if (!pool.length) return "";
  return pool[Math.abs(Math.floor(seed)) % pool.length];
}

function centerOf(bounds) {
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

/**
 * 逐帧更新宠物位置与互动事件。
 * @param {object} ctx
 * @returns {{x:number, y:number, status:string, distance:number, facing:number, events:Array}}
 */
function tick(ctx) {
  const {
    pet,
    bounds,
    cursor = { x: 0, y: 0, speed: 0 },
    display = { x: 0, y: 0, width: 1920, height: 1040 },
    idleMs = 0,
    dt = 16,
    focusMode = false,
    seed = 0,
  } = ctx;

  const events = [];
  const personality = PERSONALITIES[pet.personality] || PERSONALITIES.curious;
  const cfg = {
    ...DEFAULT_INTERACTIONS,
    ...(pet.interactions || {}),
    proximityRadius: pet.interactions?.proximityRadius ?? personality.proximityRadius,
  };
  const margin = cfg.boundaryMargin ?? 8;
  const clampX = (x) => clamp(x, display.x + margin, display.x + display.width - bounds.width - margin);
  const clampY = (y) => clamp(y, display.y + margin, display.y + display.height - bounds.height - margin);

  if (focusMode || cfg.enabled === false) {
    return {
      x: clampX(bounds.x), y: clampY(bounds.y),
      status: "paused", distance: Infinity, facing: 1, events,
    };
  }

  const c = centerOf(bounds);
  const dx = cursor.x - c.x;
  const dy = cursor.y - c.y;
  const distance = Math.hypot(dx, dy) || 0.0001;
  const radius = Math.max(40, cfg.proximityRadius || personality.proximityRadius);
  const keep = Math.max(24, cfg.keepDistance ?? 56);
  const speed = clamp(personality.speed || 0.09, 0.01, 0.4);
  const factor = clamp(dt / 16.67, 0.2, 4);
  const facing = dx >= 0 ? 1 : -1;
  const shouldDodge = cfg.dodgeCursor || personality.dodge;

  let x = bounds.x;
  let y = bounds.y;
  let status = "idle";

  if (shouldDodge && distance < radius * 0.85) {
    status = "dodge";
    const push = speed * 2.2 * factor;
    x -= (dx / distance) * push;
    y -= (dy / distance) * push;
    events.push({ type: "action", actionId: cfg.hoverAction || personality.hoverAction, reason: "dodge" });
  } else if (cfg.followCursor && cursor.speed > 0.2 && distance > keep) {
    status = "follow";
    const boost = 1 + Math.min(0.8, (cursor.speed || 0) / 45);
    const step = Math.min(distance - keep, speed * (personality.followStrength || 0.7) * 2.6 * boost * factor);
    x += (dx / distance) * step;
    y += (dy / distance) * step;
    if (seed % 7 === 0) events.push({ type: "action", actionId: "chase", reason: "follow" });
  } else if (cfg.idleWander && idleMs > (personality.idleSeconds || 22) * 1000) {
    status = "sleep";
    const drift = Math.sin(seed / 13) * 0.18 * factor;
    x += drift;
    y += Math.abs(Math.cos(seed / 17)) * 0.12 * factor;
    if (seed % 5 === 0) {
      events.push({
        type: "action", actionId: "sleep", reason: "idle",
        bubble: pickLine(pet.lines, "idle", seed),
      });
    }
  } else if (cfg.reactToHover && distance < radius * 0.6) {
    status = "hover";
  } else {
    // 闲置轻微呼吸式浮动不移动窗口，仅由渲染层做动作
    status = "idle";
  }

  return {
    x: clampX(x),
    y: clampY(y),
    status,
    distance,
    facing,
    events,
  };
}

function reactionFor(pet, kind, seed = 0) {
  const personality = PERSONALITIES[pet.personality] || PERSONALITIES.curious;
  const cfg = pet.interactions || {};
  const map = {
    hover: cfg.hoverAction || personality.hoverAction,
    click: cfg.clickAction || personality.clickAction,
    feed: "eat",
    greet: "greet",
  };
  return {
    actionId: map[kind] || "bounce",
    bubble: pickLine(pet.lines, kind, seed),
  };
}

module.exports = { tick, pickLine, centerOf, reactionFor };
