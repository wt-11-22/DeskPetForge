"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  colorDistance, detectBackgroundColor, transparencyRatio,
  removeBackground, autoCrop,
} = require("../src/core/matting");

function makeImage(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b, a] = paint(x, y);
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
    }
  }
  return data;
}

test("colorDistance 对同色返回 0，对差异返回正值", () => {
  assert.equal(colorDistance(20, 30, 40, 20, 30, 40), 0);
  assert.ok(colorDistance(0, 0, 0, 255, 255, 255) > 250);
});

test("detectBackgroundColor 识别白色背景", () => {
  const data = makeImage(40, 40, (x, y) =>
    (x > 14 && x < 26 && y > 14 && y < 26) ? [220, 40, 40, 255] : [255, 255, 255, 255]);
  const bg = detectBackgroundColor(data, 40, 40);
  assert.ok(bg.r > 245 && bg.g > 245 && bg.b > 245);
  assert.ok(bg.confidence > 0.7);
});

test("removeBackground 去除边缘白底，保留主体及内部白点", () => {
  const data = makeImage(40, 40, (x, y) => {
    if (x > 12 && x < 28 && y > 12 && y < 28) {
      if (x > 18 && x < 22 && y > 18 && y < 22) return [255, 255, 255, 255];
      return [220, 40, 40, 255];
    }
    return [255, 255, 255, 255];
  });
  const res = removeBackground(data, 40, 40, { tolerance: 30, feather: 12 });
  assert.equal(res.data[(0 * 40 + 0) * 4 + 3], 0, "角落背景应透明");
  assert.equal(res.data[(20 * 40 + 14) * 4 + 3], 255, "红色主体不透明");
  assert.equal(res.data[(20 * 40 + 20) * 4 + 3], 255, "被主体包围的内部白点不应误删");
  assert.ok(res.removed > 800);
  assert.equal(hasAllOpaque(data, 40, 40), true, "输入数据不应被原地修改");
});

function hasAllOpaque(data) {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}

test("removeBackground 对已透明图片不重复去背", () => {
  const data = makeImage(20, 20, (x, y) =>
    (x - 10) ** 2 + (y - 10) ** 2 < 36 ? [10, 200, 100, 255] : [255, 255, 255, 0]);
  const res = removeBackground(data, 20, 20, { tolerance: 80 });
  assert.equal(res.alreadyTransparent, true);
  assert.equal(res.data[(10 * 20 + 10) * 4 + 3], 255);
});

test("autoCrop 去掉透明留白并保留边距", () => {
  const data = makeImage(30, 30, (x, y) =>
    (x >= 10 && x <= 14 && y >= 8 && y <= 12) ? [0, 120, 255, 255] : [0, 0, 0, 0]);
  const cropped = autoCrop(data, 30, 30, 2);
  assert.equal(cropped.bounds.x, 8);
  assert.equal(cropped.bounds.y, 6);
  assert.equal(cropped.width, 9);
  assert.equal(cropped.height, 9);
  assert.equal(cropped.data[(4 * 9 + 4) * 4 + 2], 255, "主体中心像素保留");
  assert.ok(transparencyRatio(cropped.data) < 0.75, "边距内透明像素符合预期");
  assert.equal(autoCrop(data, 30, 30, 0).width, 5);
});

test("像素尺寸不匹配时抛出清晰错误", () => {
  assert.throws(() => removeBackground(new Uint8ClampedArray(10), 4, 4), /不匹配/);
  assert.throws(() => autoCrop(new Uint8ClampedArray(10), 4, 4), /不匹配/);
});
