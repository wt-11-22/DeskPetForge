"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { tick, reactionFor, pickLine } = require("../src/core/behavior");
const { makeDefaultPet } = require("../src/core/presets");

const display = { x: 0, y: 0, width: 1920, height: 1040 };

test("跟随模式下宠物朝鼠标靠近且不越过保持距离", () => {
  const pet = makeDefaultPet({ personality: "curious" });
  const bounds = { x: 100, y: 100, width: 100, height: 100 };
  const out = tick({
    pet, bounds, display, dt: 16, seed: 1,
    cursor: { x: 400, y: 100, speed: 12 }, idleMs: 0,
  });
  assert.equal(out.status, "follow");
  assert.ok(out.x > bounds.x, "应向鼠标右移");
  assert.equal(out.facing, 1);
  assert.ok(out.x >= display.x && out.x <= display.width - bounds.width);
});

test("胆小性格靠近鼠标时向反方向躲开", () => {
  const pet = makeDefaultPet({ personality: "shy" });
  const bounds = { x: 300, y: 300, width: 100, height: 100 };
  const out = tick({
    pet, bounds, display, dt: 16, seed: 2,
    cursor: { x: 370, y: 350, speed: 10 }, idleMs: 0,
  });
  assert.equal(out.status, "dodge");
  assert.ok(out.x < bounds.x);
  assert.ok(out.events.some((e) => e.reason === "dodge"));
});

test("专注模式与关闭互动时位置锁定", () => {
  const pet = makeDefaultPet();
  const bounds = { x: 200, y: 200, width: 100, height: 100 };
  const paused = tick({
    pet, bounds, display, focusMode: true,
    cursor: { x: 600, y: 200, speed: 30 }, idleMs: 50000,
  });
  assert.equal(paused.status, "paused");
  assert.equal(paused.x, bounds.x);
  assert.equal(paused.y, bounds.y);
  assert.equal(paused.events.length, 0);
});

test("窗口位置被限制在工作区内", () => {
  const pet = makeDefaultPet();
  const out = tick({
    pet, bounds: { x: display.width + 80, y: -100, width: 100, height: 100 },
    display, focusMode: true, cursor: { x: 0, y: 0 },
  });
  assert.equal(out.x, display.width - 100 - (pet.interactions.boundaryMargin ?? 8));
  assert.equal(out.y, pet.interactions.boundaryMargin ?? 8);
});

test("reactionFor 与 pickLine 返回对应动作与台词", () => {
  const pet = makeDefaultPet({ personality: "playful" });
  assert.equal(reactionFor(pet, "click").actionId, "pat");
  assert.equal(reactionFor(pet, "feed").actionId, "eat");
  assert.ok(pickLine(pet.lines, "click", 0).length > 0);
  assert.equal(pickLine({}, "unknown", 0), "");
});
