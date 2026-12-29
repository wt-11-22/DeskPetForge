"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { breathing, gazeTarget, smoothGaze, createFling, stepFling } = require("../src/core/procedural");

test("呼吸在周期内对称且保持脚底锚定", () => {
  const a = breathing(0, { period: 2600, amplitude: 0.04 });
  const b = breathing(650, { period: 2600, amplitude: 0.04 });
  const c = breathing(2600, { period: 2600, amplitude: 0.04 });
  assert.ok(Math.abs(a.scaleX - 1) < 1e-9);
  assert.ok(b.scaleY > 1 && b.scaleX < 1 && b.offsetY < 0);
  assert.ok(Math.abs(c.scaleY - a.scaleY) < 1e-9);
});

test("注意力跟随随距离衰减，超出半径归零", () => {
  const center = { x: 500, y: 500 };
  const near = gazeTarget({ x: 560, y: 500 }, center, 240);
  const far = gazeTarget({ x: 900, y: 500 }, center, 240);
  assert.ok(near.strength > 0 && near.tilt > 0);
  assert.equal(far.strength, 0);
  assert.equal(far.tilt, 0);
  assert.ok(Math.abs(gazeTarget({ x: 440, y: 500 }, center, 240).tilt + near.tilt) < 1e-9);
});

test("平滑视线逐步逼近目标而不是瞬间跳变", () => {
  const target = gazeTarget({ x: 600, y: 500 }, { x: 500, y: 500 }, 240);
  const once = smoothGaze({ tilt: 0, dx: 0, dy: 0, strength: 0 }, target, 16);
  assert.ok(once.tilt > 0 && once.tilt < target.tilt);
  let g = once;
  for (let i = 0; i < 60; i++) g = smoothGaze(g, target, 16);
  assert.ok(Math.abs(g.tilt - target.tilt) < 0.05);
});

test("甩飞受重力下落、触底反弹并最终停住", () => {
  let s = createFling({ x: 100, y: 100, vx: 0.8, vy: -0.4, floorY: 600 });
  let maxBounce = 0;
  let frame = null;
  for (let i = 0; i < 400 && !s.landed; i++) {
    frame = stepFling(s, 16);
    s = frame.state;
    if (s.bounces > maxBounce) maxBounce = s.bounces;
    assert.ok(s.y <= s.floorY + 0.001, "不应穿透地面");
  }
  assert.ok(maxBounce >= 1, "应有一次触底反弹");
  assert.equal(s.landed, true);
  assert.ok(s.y === s.floorY);
  assert.ok(frame.scaleX >= frame.scaleY);
});

test("甩飞碰到水平边界会反弹", () => {
  let s = createFling({ x: 20, y: 100, vx: -1.2, vy: 0, floorY: 900, minX: 0, maxX: 1000 });
  for (let i = 0; i < 20; i++) s = stepFling(s, 16).state;
  assert.ok(s.vx > 0, "撞左边界后应向右反弹");
  assert.ok(s.x >= 0);
});
