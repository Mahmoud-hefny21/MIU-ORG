const RING_FRACTIONS = [0.42, 0.54, 0.66, 0.78, 0.90];
const SECTORS = 16;

function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function lumaAt(data, width, height, x, y) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= width || iy >= height) return 255;
  const idx = (width * iy + ix) << 2;
  return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
}

function rgbAt(data, width, height, x, y) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= width || iy >= height) return [255, 255, 255];
  const idx = (width * iy + ix) << 2;
  return [data[idx], data[idx + 1], data[idx + 2]];
}

function findDiscBounds(data, width, height) {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 180));
  let count = 0;

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (lumaAt(data, width, height, x, y) < 62) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        count++;
      }
    }
  }
  if (count < 20 || maxX <= minX || maxY <= minY) return null;
  const w = maxX - minX;
  const h = maxY - minY;
  if (Math.abs(w - h) > Math.max(w, h) * 0.22) return null;
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    radius: (w + h) / 4,
  };
}

function findOrientationAngle(data, width, height, cx, cy, discRadius) {
  const r = discRadius * RING_FRACTIONS[4];
  const samples = 180;
  let sumSin = 0;
  let sumCos = 0;
  let hits = 0;

  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const [red, green, blue] = rgbAt(data, width, height, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    // Detect MIU Burgundy orientation anchor arc
    if (red > 110 && red - green > 55 && red - blue > 45) {
      sumCos += Math.cos(a);
      sumSin += Math.sin(a);
      hits++;
    }
  }
  if (hits < 2) return null;
  // The anchor arc spans [baseAngle, baseAngle + step], so its center is at baseAngle + step/2
  const anchorCenter = Math.atan2(sumSin, sumCos);
  return anchorCenter - Math.PI / SECTORS;
}

export function decodeMiuCircleCode(data, width, height) {
  const disc = findDiscBounds(data, width, height);
  if (!disc || disc.radius < 40) return null;

  const baseAngle = findOrientationAngle(data, width, height, disc.cx, disc.cy, disc.radius);
  if (baseAngle === null) return null;

  const step = (Math.PI * 2) / SECTORS;
  const lumas = [];

  for (let ring = 0; ring < 4; ring++) {
    const r = disc.radius * RING_FRACTIONS[ring];
    for (let s = 0; s < SECTORS; s++) {
      const a = baseAngle + (s + 0.5) * step;
      // Average 3 radial-tangential samples around sector center for noise resilience
      const l0 = lumaAt(data, width, height, disc.cx + Math.cos(a) * r, disc.cy + Math.sin(a) * r);
      const l1 = lumaAt(data, width, height, disc.cx + Math.cos(a - 0.03) * r, disc.cy + Math.sin(a - 0.03) * r);
      const l2 = lumaAt(data, width, height, disc.cx + Math.cos(a + 0.03) * r, disc.cy + Math.sin(a + 0.03) * r);
      lumas.push((l0 + l1 + l2) / 3);
    }
  }

  // Adaptive threshold halfway between grey dashes (~135) and white dashes (~255)
  const minL = Math.min(...lumas);
  const maxL = Math.max(...lumas);
  if (maxL - minL < 40) return null;
  const threshold = (minL + maxL) / 2;

  const bytes = new Uint8Array(8);
  for (let i = 0; i < 64; i++) {
    if (lumas[i] >= threshold) {
      bytes[i >> 3] |= 1 << (7 - (i & 7));
    }
  }

  const payload = bytes.slice(0, 6);
  const expectedCrc = (bytes[6] << 8) | bytes[7];
  if (crc16(payload) !== expectedCrc) return null;

  return Array.from(payload, b => b.toString(16).padStart(2, '0')).join('');
}
