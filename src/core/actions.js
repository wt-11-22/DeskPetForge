"use strict";

/** 动作关键帧模型、缓动与插值求值：纯逻辑，浏览器与主进程共用。 */

const { clamp } = require("./matting");

const EASINGS = ["linear", "easeIn", "easeOut", "easeInOut", "bounce", "elastic", "spring", "step"];
const TRIGGER_TYPES = ["manual", "click", "hover", "proximity", "idle", "random", "feed", "greet"];

const EASING_FN = {
  linear: (t) => t,
  easeIn: (t) => t * t,
  easeOut: (t) => 1 - (1 - t) * (1 - t),
  easeInOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  bounce: (t) => {
    const n1 = 7.5625, d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
  elastic: (t) => {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
  },
  spring: (t) => 1 - Math.exp(-6 * t) * Math.cos(12 * t),
  step: (t) => (t < 1 ? 0 : 1),
};

const NUMERIC_FIELDS = ["x", "y", "scale", "rotate", "opacity"];
const DEFAULT_FRAME = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, flipX: false };

function easing(name) {
  return EASING_FN[name] || EASING_FN.linear;
}

function normalizeAction(raw = {}) {
  const keyframes = (Array.isArray(raw.keyframes) ? raw.keyframes : [])
    .map((kf) => ({
      t: clamp(Number(kf.t) || 0, 0, 1),
      x: Number(kf.x) || 0,
      y: Number(kf.y) || 0,
      scale: clamp(Number(kf.scale ?? 1) || 0.05, 0.05, 4),
      rotate: Number(kf.rotate) || 0,
      opacity: clamp(Number(kf.opacity ?? 1), 0, 1),
      flipX: Boolean(kf.flipX),
    }))
    .sort((a, b) => a.t - b.t);
  if (!keyframes.length) {
    keyframes.push({ ...DEFAULT_FRAME, t: 0 }, { ...DEFAULT_FRAME, t: 1 });
  }
  if (keyframes.length === 1) {
    keyframes.push({ ...keyframes[0], t: 1 });
  }
  const trigger = raw.trigger && typeof raw.trigger === "object" ? raw.trigger : { type: raw.trigger || "manual", value: 0 };
  return {
    id: String(raw.id || `act_${Math.random().toString(36).slice(2, 8)}`),
    name: String(raw.name || "新动作"),
    duration: clamp(Number(raw.duration) || 800, 80, 20000),
    loop: Boolean(raw.loop),
    easing: EASINGS.includes(raw.easing) ? raw.easing : "linear",
    bubble: String(raw.bubble || ""),
    sound: String(raw.sound || ""),
    trigger: {
      type: TRIGGER_TYPES.includes(trigger.type) ? trigger.type : "manual",
      value: Number(trigger.value) || 0,
    },
    keyframes,
  };
}

function validateAction(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object") return ["动作必须是对象"];
  if (!Array.isArray(raw.keyframes) || raw.keyframes.length < 2) errors.push("至少需要 2 个关键帧");
  if (Number(raw.duration) <= 0) errors.push("时长必须大于 0");
  if (raw.easing && !EASINGS.includes(raw.easing)) errors.push(`未知缓动：${raw.easing}`);
  if (raw.trigger && !TRIGGER_TYPES.includes(typeof raw.trigger === "string" ? raw.trigger : raw.trigger.type)) {
    errors.push("未知触发条件");
  }
  for (const [index, frame] of (raw.keyframes || []).entries()) {
    if (!Number.isFinite(Number(frame.t)) || Number(frame.t) < 0 || Number(frame.t) > 1) {
      errors.push(`关键帧 ${index + 1} 的时间需在 0~1 之间`);
    }
    if (Number(frame.scale) <= 0) errors.push(`关键帧 ${index + 1} 的缩放需大于 0`);
    if (Number(frame.opacity) < 0 || Number(frame.opacity) > 1) {
      errors.push(`关键帧 ${index + 1} 的透明度需在 0~1 之间`);
    }
  }
  return errors;
}

/** 计算 progress(0~1) 时刻的变换值 */
function evaluateAction(action, progress) {
  const frames = (action.keyframes || []).length >= 2 ? action.keyframes : normalizeAction(action).keyframes;
  const loop = action.loop !== false;
  let t = Number(progress) || 0;
  if (loop) {
    t = ((t % 1) + 1) % 1;
  } else {
    t = clamp(t, 0, 1);
  }
  let left = frames[0];
  let right = frames[0];
  if (t >= frames[frames.length - 1].t) {
    left = right = frames[frames.length - 1];
  } else {
    for (let i = 0; i < frames.length - 1; i++) {
      if (t >= frames[i].t && t <= frames[i + 1].t) {
        left = frames[i];
        right = frames[i + 1];
        break;
      }
    }
  }
  const span = Math.max(0.00001, right.t - left.t);
  const local = clamp((t - left.t) / span, 0, 1);
  const eased = easing(action.easing || "linear")(local);
  const out = { flipX: Boolean(left.flipX) };
  for (const field of NUMERIC_FIELDS) {
    const a = Number(left[field] ?? DEFAULT_FRAME[field]);
    const b = Number(right[field] ?? DEFAULT_FRAME[field]);
    out[field] = a + (b - a) * eased;
  }
  out.scale = Math.max(0.05, out.scale);
  out.opacity = clamp(out.opacity, 0, 1);
  return out;
}

/** 动作开始/结束的便捷判断 */
function isActionFinished(action, elapsedMs) {
  if (!action || action.loop) return false;
  return elapsedMs >= action.duration;
}

module.exports = {
  EASINGS,
  TRIGGER_TYPES,
  easing,
  normalizeAction,
  validateAction,
  evaluateAction,
  isActionFinished,
};
