"use strict";

/** 程序化动作：呼吸挤压、光标注意力跟随、拖拽甩飞与落地回弹。纯逻辑，可单测。 */

const { clamp } = require("./matting");

const GRAVITY = 0.0016; // px / ms^2
const BOUNCE = 0.42;
const FRICTION = 0.78;

/** 脚底锚定的呼吸：横向与纵向反向微变，比等比缩放更像活物 */
function breathing(now, options = {}) {
  const period = Math.max(600, Number(options.period) || 2600);
  const amp = clamp(Number(options.amplitude ?? 0.035), 0, 0.15);
  const wave = Math.sin((now / period) * Math.PI * 2);
  return {
    scaleX: 1 - wave * amp * 0.55,
    scaleY: 1 + wave * amp,
    offsetY: -wave * amp * 14,
  };
}

/**
 * 光标注意力目标：宠物朝光标方向微微侧身/偏移，距离越远影响越弱。
 * @param {{x:number,y:number}} cursor 全局光标坐标
 * @param {{x:number,y:number}} center 宠物中心全局坐标
 * @param {number} radius 感应半径
 */
function gazeTarget(cursor, center, radius = 240) {
  const r = Math.max(40, Number(radius) || 240);
  const dx = (Number(cursor?.x) || 0) - (Number(center?.x) || 0);
  const dy = (Number(cursor?.y) || 0) - (Number(center?.y) || 0);
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist >= r) {
    return { tilt: 0, dx: 0, dy: 0, strength: 0 };
  }
  const strength = clamp(1 - dist / r, 0, 1);
  const nx = dx / r;
  const ny = dy / r;
  return {
    tilt: clamp(nx * 9 * strength, -8, 8),
    dx: clamp(nx * 6 * strength, -5, 5),
    dy: clamp(ny * 4 * strength, -3, 3),
    strength,
  };
}

/** 指数平滑，避免视线/倾斜生硬跳变 */
function smoothGaze(current, target, dt) {
  const k = 1 - Math.exp(-Math.max(0, dt) / 110);
  const g = (a = 0, b = 0) => a + (b - a) * k;
  return {
    tilt: g(current?.tilt, target.tilt),
    dx: g(current?.dx, target.dx),
    dy: g(current?.dy, target.dy),
    strength: g(current?.strength, target.strength),
  };
}

function createFling({ x, y, vx = 0, vy = 0, floorY, minX = -80, maxX = 4000 }) {
  return {
    x, y, vx: clamp(vx, -2.8, 2.8), vy: clamp(vy, -2.8, 2.8),
    floorY, minX, maxX, squash: 0, bounces: 0, landed: false,
  };
}

/** 推进一帧甩飞物理，返回窗口新位置与挤压变形 */
function stepFling(state, dt) {
  const step = clamp(Number(dt) || 16, 0, 64);
  const s = { ...state };
  if (!s.landed) {
    s.vy += GRAVITY * step;
    s.x += s.vx * step;
    s.y += s.vy * step;
    if (s.x < s.minX) { s.x = s.minX; s.vx = Math.abs(s.vx) * 0.55; }
    if (s.x > s.maxX) { s.x = s.maxX; s.vx = -Math.abs(s.vx) * 0.55; }
    if (s.y >= s.floorY) {
      s.y = s.floorY;
      if (Math.abs(s.vy) > 0.16 && s.bounces < 3) {
        s.vy = -Math.abs(s.vy) * BOUNCE;
        s.vx *= FRICTION;
        s.squash = clamp(Math.abs(s.vy) * 1.8 + 0.35, 0, 1);
        s.bounces += 1;
      } else {
        s.vy = 0;
        s.vx *= 0.6;
        s.squash = clamp(Math.abs(s.vx) * 0.4 + 0.18, 0, 0.6);
        s.landed = Math.abs(s.vx) < 0.05;
      }
    }
  }
  s.squash = Math.max(0, s.squash - step / 240);
  const tilt = clamp(s.vx * 9, -14, 14) * (1 - s.squash * 0.5);
  return {
    state: s,
    x: s.x,
    y: s.y,
    landed: s.landed,
    scaleX: 1 + s.squash * 0.16 + Math.min(0.08, Math.abs(s.vx) * 0.03),
    scaleY: 1 - s.squash * 0.16,
    tilt,
  };
}

module.exports = { breathing, gazeTarget, smoothGaze, createFling, stepFling };
