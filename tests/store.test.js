"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createStore } = require("../src/core/store");
const { makeDefaultPet } = require("../src/core/presets");

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deskpetforge-test-"));
  return { dir, store: createStore(dir) };
}

test("新目录初始化为空宠物库并提供默认设置", () => {
  const { dir, store } = tempStore();
  const state = store.loadState();
  assert.deepEqual(state.pets, []);
  assert.equal(state.settings.theme, "light");
  assert.ok(fs.existsSync(path.join(dir, "images")));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("宠物 CRUD、图片保存与读取", () => {
  const { dir, store } = tempStore();
  const pet = makeDefaultPet({ name: "小橘", width: 160, height: 160 });
  pet.imageFile = store.saveImage(pet.id, PNG_1PX);
  store.upsertPet(pet);

  const loaded = store.loadState();
  assert.equal(loaded.pets.length, 1);
  assert.equal(loaded.pets[0].name, "小橘");
  assert.equal(loaded.pets[0].size.width, 160);
  assert.equal(loaded.pets[0].actions.length, pet.actions.length);
  assert.equal(store.readImageDataUrl(loaded.pets[0].imageFile), PNG_1PX);

  store.upsertPet({ ...loaded.pets[0], name: "大橘" });
  assert.equal(store.loadState().pets[0].name, "大橘");

  store.deletePet(pet.id);
  assert.equal(store.loadState().pets.length, 0);
  assert.equal(fs.existsSync(path.join(dir, "images", pet.imageFile)), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("设置可增量保存", () => {
  const { dir, store } = tempStore();
  store.saveSettings({ theme: "light", focusMode: true });
  const settings = store.loadState().settings;
  assert.equal(settings.theme, "light");
  assert.equal(settings.focusMode, true);
  assert.equal(settings.reminders.length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("导出与导入分享包保留图片与自定义动作", () => {
  const { dir, store } = tempStore();
  const pet = makeDefaultPet({ name: "团子" });
  pet.imageFile = store.saveImage(pet.id, PNG_1PX);
  pet.actions = [{ id: "spin", name: "转圈", duration: 500, keyframes: [{ t: 0, rotate: 0 }, { t: 1, rotate: 360 }] }];
  store.upsertPet(pet);

  const bundle = store.exportBundle(pet.id);
  assert.equal(bundle.format, "deskpetforge-bundle");
  assert.equal(bundle.imageDataUrl, PNG_1PX);

  const imported = store.importBundle(JSON.parse(JSON.stringify(bundle)));
  assert.notEqual(imported.id, pet.id);
  assert.equal(imported.name, "团子 (导入)");
  assert.equal(imported.actions[0].name, "转圈");
  assert.equal(store.readImageDataUrl(imported.imageFile), PNG_1PX);
  assert.equal(store.loadState().pets.length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("退出时只更新位置，不会清空宠物档案", () => {
  const { dir, store } = tempStore();
  const pet = makeDefaultPet({ name: "团子" });
  store.upsertPet(pet);
  const count = store.updatePositions({ [pet.id]: { x: 111, y: 222 } });
  assert.equal(count, 1);
  const loaded = store.loadState();
  assert.equal(loaded.pets.length, 1);
  assert.deepEqual(loaded.pets[0].position, { x: 111, y: 222 });
  assert.equal(loaded.pets[0].name, "团子");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("非法分享包与非法图片被拒绝", () => {
  const { dir, store } = tempStore();
  assert.throws(() => store.importBundle({ format: "other" }), /分享包/);
  assert.throws(() => store.saveImage("x", "https://example.com/a.png"), /base64/);
  fs.rmSync(dir, { recursive: true, force: true });
});
