"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  BUILTIN_ACTIONS, PERSONALITIES, DEFAULT_LINES,
  DEFAULT_INTERACTIONS, makeDefaultPet, defaultSettings,
} = require("../src/core/presets");

test("动作库涵盖待机、互动与情绪动作", () => {
  const ids = new Set(BUILTIN_ACTIONS.map((a) => a.id));
  for (const id of ["breathe", "blink", "bounce", "wiggle", "greet", "pat", "sleep", "chase", "dodge", "eat"]) {
    assert.ok(ids.has(id), `缺少内置动作 ${id}`);
  }
  assert.equal(new Set(BUILTIN_ACTIONS.map((a) => a.id)).size, BUILTIN_ACTIONS.length, "动作 id 必须唯一");
});

test("性格参数完整且默认宠物继承互动配置", () => {
  assert.deepEqual(Object.keys(PERSONALITIES).sort(), ["calm", "curious", "playful", "shy"]);
  for (const p of Object.values(PERSONALITIES)) {
    assert.ok(p.followStrength >= 0 && p.followStrength <= 1);
    assert.ok(p.proximityRadius > 0);
    assert.ok(BUILTIN_ACTIONS.some((a) => a.id === p.hoverAction));
    assert.ok(BUILTIN_ACTIONS.some((a) => a.id === p.clickAction));
  }
  const pet = makeDefaultPet({ name: "阿白", personality: "shy", width: 200, height: 200 });
  assert.equal(pet.name, "阿白");
  assert.equal(pet.personality, "shy");
  assert.equal(pet.size.width, 200);
  assert.equal(pet.actions.length, BUILTIN_ACTIONS.length);
  assert.equal(pet.lines.click.length, DEFAULT_LINES.click.length);
  assert.equal(pet.interactions.proximityRadius, DEFAULT_INTERACTIONS.proximityRadius);
  assert.ok(pet.id.startsWith("pet_"));
});

test("默认设置包含提醒与快捷键", () => {
  const s = defaultSettings();
  assert.equal(s.theme, "light");
  assert.ok(s.reminders.length >= 2);
  assert.ok(s.shortcuts.toggleFocus);
});
