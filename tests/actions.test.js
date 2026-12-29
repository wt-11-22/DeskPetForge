"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeAction, validateAction, evaluateAction, isActionFinished, EASINGS } = require("../src/core/actions");
const { BUILTIN_ACTIONS } = require("../src/core/presets");

test("所有内置动作都通过校验", () => {
  assert.ok(BUILTIN_ACTIONS.length >= 10);
  for (const action of BUILTIN_ACTIONS) {
    assert.deepEqual(validateAction(action), [], action.id);
    const norm = normalizeAction(action);
    assert.ok(norm.keyframes.length >= 2);
  }
});

test("normalizeAction 排序关键帧并补齐缺省字段", () => {
  const norm = normalizeAction({
    name: "测试",
    keyframes: [{ t: 1, y: 0 }, { t: 0, y: -20 }],
  });
  assert.equal(norm.keyframes[0].t, 0);
  assert.equal(norm.keyframes[0].y, -20);
  assert.equal(norm.keyframes[1].scale, 1);
  assert.ok(norm.id.startsWith("act_"));
  assert.equal(norm.easing, "linear");
});

test("validateAction 报告非法时长、缓动与关键帧", () => {
  const errors = validateAction({
    duration: -5,
    easing: "unknown",
    trigger: { type: "teleport" },
    keyframes: [{ t: 1.5, scale: -1, opacity: 2 }],
  });
  assert.ok(errors.length >= 4);
  assert.ok(errors.some((e) => /时长/.test(e)));
  assert.ok(errors.some((e) => /缓动/.test(e)));
  assert.ok(errors.some((e) => /触发/.test(e)));
  assert.ok(errors.some((e) => /关键帧/.test(e)));
});

test("evaluateAction 在关键帧之间线性插值", () => {
  const action = normalizeAction({
    easing: "linear", loop: false, duration: 1000,
    keyframes: [
      { t: 0, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
      { t: 1, x: 100, y: -40, scale: 1.5, rotate: 20, opacity: 0.5 },
    ],
  });
  const mid = evaluateAction(action, 0.5);
  assert.equal(mid.x, 50);
  assert.equal(mid.y, -20);
  assert.equal(mid.scale, 1.25);
  assert.equal(mid.rotate, 10);
  assert.equal(mid.opacity, 0.75);
  assert.equal(evaluateAction(action, 2).x, 100, "非循环动作停在末帧");
});

test("循环动作取模，缓动与翻转生效", () => {
  const action = normalizeAction({
    easing: "easeIn", loop: true,
    keyframes: [{ t: 0, x: 0, flipX: true }, { t: 1, x: 100 }],
  });
  const q = evaluateAction(action, 1.25);
  assert.equal(q.x, 6.25, "1.25 取模为 0.25，easeIn(0.25) -> 6.25");
  assert.equal(q.flipX, true);
  for (const name of EASINGS) {
    const out = evaluateAction({ ...action, easing: name }, 0.5);
    assert.ok(Number.isFinite(out.x), name);
  }
});

test("isActionFinished 只判断非循环动作", () => {
  assert.equal(isActionFinished({ duration: 500, loop: false }, 499), false);
  assert.equal(isActionFinished({ duration: 500, loop: false }, 500), true);
  assert.equal(isActionFinished({ duration: 500, loop: true }, 5000), false);
});
