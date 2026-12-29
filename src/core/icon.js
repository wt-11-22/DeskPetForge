"use strict";

/** 纯 Node 生成应用/托盘 PNG 图标（无外部依赖）。 */

const zlib = require("node:zlib");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, payload) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(payload.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), payload]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** 生成 64x64 绿色圆底 + 白色猫脸剪影 PNG */
function makeIconPng(size = 64) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size * 2 - 1;
      const ny = (y + 0.5) / size * 2 - 1;
      const inCircle = nx * nx + ny * ny <= 0.94 * 0.94;
      const inEar = (
        (Math.abs(nx + 0.34) < 0.2 && ny > -0.62 && ny < -0.18 && Math.abs(nx + 0.34) < 0.2 + (ny + 0.62) * 0.45) ||
        (Math.abs(nx - 0.34) < 0.2 && ny > -0.62 && ny < -0.18 && Math.abs(nx - 0.34) < 0.2 + (ny + 0.62) * 0.45)
      );
      const inHead = (nx * nx) / 0.42 + ((ny - 0.06) ** 2) / 0.36 <= 1;
      const inEye = (
        ((nx + 0.16) ** 2 + (ny - 0.02) ** 2 < 0.0042) ||
        ((nx - 0.16) ** 2 + (ny - 0.02) ** 2 < 0.0042)
      );
      const isWhite = (inEar || inHead) && !inEye;
      const i = rowStart + 1 + x * 4;
      if (!inCircle) {
        raw[i] = raw[i + 1] = raw[i + 2] = raw[i + 3] = 0;
      } else if (isWhite) {
        raw[i] = 255; raw[i + 1] = 255; raw[i + 2] = 255; raw[i + 3] = 255;
      } else {
        raw[i] = 45; raw[i + 1] = 168; raw[i + 2] = 118; raw[i + 3] = 255;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

module.exports = { makeIconPng, crc32 };
