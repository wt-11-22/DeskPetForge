"use strict";

/** 本地图片去背与裁剪：纯像素算法，不依赖 DOM，可直接做单元测试。 */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** 人眼加权色距，0 ~ 441.7 */
function colorDistance(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/** 从图片四边采样，按量化色桶投票估计背景色 */
function detectBackgroundColor(data, width, height) {
  const buckets = new Map();
  const step = Math.max(1, Math.floor(Math.min(width, height) / 100));
  const band = Math.max(1, Math.min(6, Math.floor(Math.min(width, height) / 20)));

  const sample = (x, y) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 24) return;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { r: 0, g: 0, b: 0, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.count += 1;
  };

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (x < band || x >= width - band || y < band || y >= height - band) {
        sample(x, y);
      }
    }
  }

  let best = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) best = bucket;
  }
  if (!best) return { r: 255, g: 255, b: 255, confidence: 0 };
  const total = Array.from(buckets.values()).reduce((sum, b) => sum + b.count, 0);
  return {
    r: Math.round(best.r / best.count),
    g: Math.round(best.g / best.count),
    b: Math.round(best.b / best.count),
    confidence: best.count / Math.max(1, total),
  };
}

/** 已有透明通道的像素占比 */
function transparencyRatio(data) {
  const pixels = data.length / 4;
  if (!pixels) return 0;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 16) clear += 1;
  return clear / pixels;
}

/**
 * 从四边连通区域去除背景，避免误删宠物内部同色块。
 * @param {Uint8ClampedArray|Uint8Array|number[]} source RGBA 像素
 * @returns {{data: Uint8ClampedArray, width: number, height: number, background: object, removed: number}}
 */
function removeBackground(source, width, height, options = {}) {
  const data = Uint8ClampedArray.from(source);
  if (data.length !== width * height * 4) {
    throw new Error("像素数据与尺寸不匹配");
  }
  const tolerance = clamp(options.tolerance ?? 46, 0, 180);
  const feather = clamp(options.feather ?? 20, 0, 90);
  const edgeClean = options.edgeClean !== false;
  const alreadyTransparent = transparencyRatio(data) > 0.12 && options.force !== true;
  const background = options.backgroundColor || detectBackgroundColor(data, width, height);
  const threshold = tolerance + feather;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const push = (idx) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  if (!alreadyTransparent) {
    for (let x = 0; x < width; x++) {
      push(x);
      push((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      push(y * width);
      push(y * width + width - 1);
    }

    while (head < tail) {
      const idx = queue[head++];
      const p = idx * 4;
      const dist = colorDistance(
        data[p], data[p + 1], data[p + 2],
        background.r, background.g, background.b,
      );
      if (dist > threshold) continue;
      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0) push(idx - 1);
      if (x < width - 1) push(idx + 1);
      if (y > 0) push(idx - width);
      if (y < height - 1) push(idx + width);
    }
  }

  let removed = 0;
  for (let idx = 0; idx < width * height; idx++) {
    const p = idx * 4;
    if (data[p + 3] < 8) {
      removed += 1;
      continue;
    }
    if (alreadyTransparent || !visited[idx]) continue;
    const dist = colorDistance(
      data[p], data[p + 1], data[p + 2],
      background.r, background.g, background.b,
    );
    if (dist <= tolerance) {
      data[p + 3] = 0;
      removed += 1;
    } else if (dist < threshold) {
      const ratio = (dist - tolerance) / Math.max(1, feather);
      data[p + 3] = Math.round(data[p + 3] * ratio);
      if (edgeClean && ratio < 0.6) {
        // 减弱背景色混入造成的白边/杂色边
        const mix = 0.35 * (1 - ratio);
        data[p] = Math.round(data[p] * (1 - mix) + background.r * mix * 0.2);
        data[p + 1] = Math.round(data[p + 1] * (1 - mix) + background.g * mix * 0.2);
        data[p + 2] = Math.round(data[p + 2] * (1 - mix) + background.b * mix * 0.2);
      }
    }
  }
  return { data, width, height, background, removed, alreadyTransparent };
}

/** 按非透明像素自动裁剪，返回新像素缓冲与边界框 */
function autoCrop(source, width, height, padding = 6) {
  if (source.length !== width * height * 4) throw new Error("像素数据与尺寸不匹配");
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (source[i + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) {
    return { data: Uint8ClampedArray.from(source), width, height, bounds: { x: 0, y: 0, width, height } };
  }
  const pad = Math.max(0, Math.floor(padding));
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(width - 1, maxX + pad);
  const y1 = Math.min(height - 1, maxY + pad);
  const outW = x1 - x0 + 1;
  const outH = y1 - y0 + 1;
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const from = ((y + y0) * width + x0) * 4;
    out.set(source.subarray(from, from + outW * 4), y * outW * 4);
  }
  return { data: out, width: outW, height: outH, bounds: { x: x0, y: y0, width: outW, height: outH } };
}

/** 生成宠物轮廓中心与占比，用于默认定位与碰撞区估算 */
function boundsOfOpaque(source, width, height) {
  return autoCrop(source, width, height, 0).bounds;
}

module.exports = {
  clamp,
  colorDistance,
  detectBackgroundColor,
  transparencyRatio,
  removeBackground,
  autoCrop,
  boundsOfOpaque,
};
