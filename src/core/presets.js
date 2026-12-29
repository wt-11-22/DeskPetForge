"use strict";

/** 内置动作库、性格参数与默认宠物档案模板。 */

const BUILTIN_ACTIONS = [
  {
    id: "breathe", name: "轻轻呼吸", duration: 2600, loop: true, easing: "easeInOut",
    trigger: { type: "manual", value: 0 }, bubble: "", sound: "",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
      { t: 0.5, x: 0, y: -3, scale: 1.035, rotate: 0, opacity: 1 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    ],
  },
  {
    id: "blink", name: "眨眨眼", duration: 320, loop: false, easing: "easeOut",
    trigger: { type: "random", value: 0 }, bubble: "", sound: "",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
      { t: 0.45, x: 0, y: 2, scale: 1.02, rotate: 0, opacity: 0.55 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    ],
  },
  {
    id: "bounce", name: "开心蹦跳", duration: 820, loop: false, easing: "easeOut",
    trigger: { type: "click", value: 0 }, bubble: "嘿嘿，再摸一下~", sound: "pop",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
      { t: 0.22, x: 0, y: 8, scale: 0.9, rotate: 0, opacity: 1 },
      { t: 0.52, x: 0, y: -34, scale: 1.08, rotate: -6, opacity: 1 },
      { t: 0.78, x: 0, y: 3, scale: 0.95, rotate: 4, opacity: 1 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    ],
  },
  {
    id: "wiggle", name: "摇摇摆摆", duration: 1100, loop: false, easing: "easeInOut",
    trigger: { type: "hover", value: 0 }, bubble: "你来啦！", sound: "",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0 },
      { t: 0.25, x: -4, y: -2, scale: 1.02, rotate: -11 },
      { t: 0.55, x: 4, y: -2, scale: 1.02, rotate: 11 },
      { t: 0.8, x: -2, y: 0, scale: 1, rotate: -5 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0 },
    ],
  },
  {
    id: "greet", name: "挥手打招呼", duration: 1000, loop: false, easing: "easeInOut",
    trigger: { type: "greet", value: 0 }, bubble: "今天也要加油呀~", sound: "bell",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0 },
      { t: 0.25, x: 0, y: -12, scale: 1.06, rotate: -10 },
      { t: 0.5, x: 0, y: -8, scale: 1.06, rotate: 10 },
      { t: 0.75, x: 0, y: -10, scale: 1.05, rotate: -8 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0 },
    ],
  },
  {
    id: "pat", name: "蹭蹭撒娇", duration: 1200, loop: false, easing: "easeOut",
    trigger: { type: "click", value: 0 }, bubble: "最最喜欢你了~", sound: "purr",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0 },
      { t: 0.35, x: -8, y: 2, scale: 1.08, rotate: -12 },
      { t: 0.7, x: 8, y: 2, scale: 1.08, rotate: 12 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0 },
    ],
  },
  {
    id: "sleep", name: "打个小盹", duration: 3600, loop: true, easing: "easeInOut",
    trigger: { type: "idle", value: 25 }, bubble: "Zzz…", sound: "",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0, opacity: 0.95 },
      { t: 0.5, x: 0, y: 5, scale: 0.96, rotate: 5, opacity: 0.82 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0, opacity: 0.95 },
    ],
  },
  {
    id: "chase", name: "迈步跟随", duration: 480, loop: true, easing: "easeOut",
    trigger: { type: "proximity", value: 0 }, bubble: "", sound: "",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: -3 },
      { t: 0.5, x: 0, y: -9, scale: 1.04, rotate: 3 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: -3 },
    ],
  },
  {
    id: "dodge", name: "害羞躲开", duration: 700, loop: false, easing: "easeOut",
    trigger: { type: "hover", value: 0 }, bubble: "呀…别靠太近~", sound: "boop",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0 },
      { t: 0.35, x: -26, y: -10, scale: 0.9, rotate: -14, flipX: true },
      { t: 1, x: -18, y: 0, scale: 1, rotate: 0, flipX: true },
    ],
  },
  {
    id: "eat", name: "开心吃东西", duration: 1300, loop: false, easing: "bounce",
    trigger: { type: "feed", value: 0 }, bubble: "好好吃！谢谢你~", sound: "yum",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0 },
      { t: 0.3, x: 0, y: -8, scale: 1.1, rotate: -5 },
      { t: 0.6, x: 0, y: 2, scale: 0.94, rotate: 5 },
      { t: 0.85, x: 0, y: -6, scale: 1.06, rotate: 0 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0 },
    ],
  },
  {
    id: "peek", name: "探头张望", duration: 1400, loop: false, easing: "spring",
    trigger: { type: "proximity", value: 0 }, bubble: "你在干嘛呀？", sound: "",
    keyframes: [
      { t: 0, x: 0, y: 10, scale: 0.92, rotate: 0, opacity: 0.7 },
      { t: 0.45, x: 0, y: -14, scale: 1.06, rotate: 6, opacity: 1 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    ],
  },
  {
    id: "stomp", name: "生气跺脚", duration: 900, loop: false, easing: "step",
    trigger: { type: "manual", value: 0 }, bubble: "哼！", sound: "boop",
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0 },
      { t: 0.3, x: -6, y: -6, scale: 1.05, rotate: -8 },
      { t: 0.6, x: 6, y: 0, scale: 0.95, rotate: 8 },
      { t: 1, x: 0, y: 0, scale: 1, rotate: 0 },
    ],
  },
];

const PERSONALITIES = {
  curious: {
    label: "好奇宝宝", description: "爱追着鼠标跑，凑近看你在做什么",
    followStrength: 0.85, dodge: false, speed: 0.09, proximityRadius: 190,
    idleSeconds: 22, hoverAction: "peek", clickAction: "bounce",
  },
  playful: {
    label: "活泼好动", description: "频繁蹦跳撒娇，互动最热情",
    followStrength: 0.65, dodge: false, speed: 0.14, proximityRadius: 150,
    idleSeconds: 14, hoverAction: "wiggle", clickAction: "pat",
  },
  shy: {
    label: "害羞胆小", description: "鼠标靠近会轻轻躲开，熟悉后蹭蹭",
    followStrength: 0.15, dodge: true, speed: 0.08, proximityRadius: 120,
    idleSeconds: 30, hoverAction: "dodge", clickAction: "wiggle",
  },
  calm: {
    label: "安静陪伴", description: "不爱乱跑，静静待在角落陪你工作",
    followStrength: 0.12, dodge: false, speed: 0.04, proximityRadius: 90,
    idleSeconds: 40, hoverAction: "blink", clickAction: "breathe",
  },
};

const DEFAULT_LINES = {
  hover: ["嗨，我在呢~", "摸摸头？", "今天辛苦啦", "看我一下嘛"],
  click: ["好痒呀哈哈~", "最喜欢你了！", "再点一下嘛", "噗噜噜~"],
  idle: ["发会儿呆…", "记得喝水哦", "伸个懒腰~", "Zzz…"],
  feed: ["啊呜！真香~", "谢谢投喂！", "能量满满~"],
  greet: ["早上好呀！", "欢迎回来~", "开工大吉！"],
};

const DEFAULT_INTERACTIONS = {
  enabled: true,
  followCursor: true,
  reactToHover: true,
  dodgeCursor: false,
  idleWander: true,
  clickThrough: false,
  alwaysOnTop: true,
  showBubbles: true,
  soundEnabled: false,
  proximityRadius: 150,
  keepDistance: 56,
  wanderRadius: 90,
  boundaryMargin: 8,
};

function makeDefaultPet(overrides = {}) {
  const now = new Date().toISOString();
  return {
    ...overrides,
    id: overrides.id || `pet_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: overrides.name || "新宠物",
    imageFile: overrides.imageFile || "",
    builtinArt: overrides.builtinArt || "",
    createdAt: overrides.createdAt || now,
    size: { width: overrides.width || 128, height: overrides.height || 128, ...(overrides.size || {}) },
    position: overrides.position || null,
    opacity: overrides.opacity ?? 1,
    personality: PERSONALITIES[overrides.personality] ? overrides.personality : "curious",
    interactions: { ...DEFAULT_INTERACTIONS, ...(overrides.interactions || {}) },
    lines: { ...DEFAULT_LINES, ...(overrides.lines || {}) },
    actions: Array.isArray(overrides.actions) ? overrides.actions : BUILTIN_ACTIONS.map((a) => ({ ...a, keyframes: a.keyframes.map((k) => ({ ...k })) })),
    stats: { affection: 0, meals: 0, interactions: 0, ...(overrides.stats || {}) },
    notes: overrides.notes || "",
  };
}

function defaultSettings() {
  return {
    theme: "light",
    focusMode: false,
    launchAtLogin: false,
    reminders: [
      { id: "water", label: "该喝水啦~", minutes: 60, enabled: true },
      { id: "rest", label: "起来活动一下吧~", minutes: 90, enabled: true },
    ],
    shortcuts: { toggleFocus: "Alt+F", togglePets: "Alt+P", openWorkshop: "Alt+W" },
    activePetId: null,
  };
}

module.exports = {
  BUILTIN_ACTIONS,
  PERSONALITIES,
  DEFAULT_LINES,
  DEFAULT_INTERACTIONS,
  makeDefaultPet,
  defaultSettings,
};
