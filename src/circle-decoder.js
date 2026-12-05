import { crc16, isScheduleRingCode, SCHEDULE_RING_RADIUS, SCHEDULE_RING_SECTORS } from './circle-schedule.js';

const RING_FRACTIONS_5 = [0.42, 0.54, 0.66, 0.78, 0.90];
const RING_FRACTIONS_6 = [0.38, 0.48, 0.58, 0.68, 0.78, 0.90];
const SECTORS = 16;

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

function findOrientationAngleAt(data, width, height, cx, cy, discRadius, fraction) {
  const r = discRadius * fraction;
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
  const anchorCenter = Math.atan2(sumSin, sumCos);
  return anchorCenter - Math.PI / SECTORS;
}

function decodeLayout(data, width, height, disc, fractions) {
  const baseAngle = findOrientationAngleAt(data, width, height, disc.cx, disc.cy, disc.radius, fractions[4]);
  if (baseAngle === null) return null;

  const step = (Math.PI * 2) / SECTORS;
  const lumas = [];

  for (let ring = 0; ring < 4; ring++) {
    const r = disc.radius * fractions[ring];
    for (let s = 0; s < SECTORS; s++) {
      const a = baseAngle + (s + 0.5) * step;
      const l0 = lumaAt(data, width, height, disc.cx + Math.cos(a) * r, disc.cy + Math.sin(a) * r);
      const l1 = lumaAt(data, width, height, disc.cx + Math.cos(a - 0.03) * r, disc.cy + Math.sin(a - 0.03) * r);
      const l2 = lumaAt(data, width, height, disc.cx + Math.cos(a + 0.03) * r, disc.cy + Math.sin(a + 0.03) * r);
      lumas.push((l0 + l1 + l2) / 3);
    }
  }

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

  const code = Array.from(payload, b => b.toString(16).padStart(2, '0')).join('');
  if (fractions.length < 6) return code;

  // Decode seamless 6th schedule ring using 3x3 cluster adaptive luma + micro-angle sweep
  const ringStep = (Math.PI * 2) / SCHEDULE_RING_SECTORS;
  const ringFraction = fractions[5];

  function sampleLumaRing(angleOffset) {
    const vals = [];
    for (let sector = 0; sector < SCHEDULE_RING_SECTORS; sector++) {
      const a = baseAngle + angleOffset + (sector + 0.5) * ringStep;
      let sum = 0;
      let count = 0;
      for (const dr of [-0.008, 0, 0.008]) {
        const rr = disc.radius * (ringFraction + dr);
        for (const da of [-0.014, 0, 0.014]) {
          sum += lumaAt(data, width, height, disc.cx + Math.cos(a + da) * rr, disc.cy + Math.sin(a + da) * rr);
          count++;
        }
      }
      vals.push(sum / count);
    }
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    if (hi - lo < 35) return null;
    const mid = (lo + hi) / 2;
    let ring = '';
    let digit = 0;
    for (let sector = 0; sector < SCHEDULE_RING_SECTORS; sector++) {
      digit = (digit << 1) | Number(vals[sector] >= mid);
      if (sector % 4 === 3) {
        ring += digit.toString(16);
        digit = 0;
      }
    }
    return ring;
  }

  for (const offset of [0, -0.025, 0.025, -0.05, 0.05]) {
    const ring = sampleLumaRing(offset);
    if (ring && isScheduleRingCode(code, ring)) return code + '.' + ring;
  }
  return null;
}

export function decodeMiuCircleCode(data, width, height) {
  const disc = findDiscBounds(data, width, height);
  if (!disc || disc.radius < 40) return null;
  // Try seamless 6-ring layout (with integrated schedule ring) first, then 5-ring layout
  return decodeLayout(data, width, height, disc, RING_FRACTIONS_6)
    ?? decodeLayout(data, width, height, disc, RING_FRACTIONS_5);
}
