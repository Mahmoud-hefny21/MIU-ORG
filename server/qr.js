import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { brandImageUrl } from './media.js';
import { crc16, scheduleRingCode, SCHEDULE_RING_RADIUS, SCHEDULE_RING_SECTORS } from '../src/circle-schedule.js';

const CANVAS_SIZE = 640;

const COLOR_WHITE = [255, 255, 255, 255];
const COLOR_DARK_DISC = [28, 30, 34, 255];    // Sleek dark charcoal disc
const COLOR_GREY_DASH = [132, 136, 144, 255]; // Soft medium grey dashes (bit 0)
const COLOR_SYNC_RED = [168, 32, 47, 255];    // Exact MIU Accent Red (#a8202f) 12-o'clock anchor

let cachedLogo = null;

async function loadLogo() {
  cachedLogo ??= fetch(brandImageUrl(process.env, 'miu-pwa-logo-192.png'), { signal: AbortSignal.timeout(3000) })
    .then(async response => {
      if (!response.ok) throw new Error('Logo unavailable');
      return PNG.sync.read(Buffer.from(await response.arrayBuffer()));
    })
    .catch(() => {
      cachedLogo = null;
      return null;
    });
  return cachedLogo;
}

export function tokenToCodeHex(token) {
  const clean = String(token || '').replace(/[^a-f0-9]/gi, '').toLowerCase();
  if (clean.length >= 12) return clean.slice(0, 12);
  return createHash('sha256').update(String(token || '')).digest('hex').slice(0, 12);
}

function payloadBitsForToken(token) {
  const hex = tokenToCodeHex(token);
  const dataBytes = Buffer.from(hex, 'hex'); // 6 bytes = 48 bits
  const checksum = crc16(dataBytes);
  const full = Buffer.alloc(8);
  dataBytes.copy(full, 0);
  full.writeUInt16BE(checksum, 6); // + 16-bit CRC = 64 bits
  const bits = [];
  for (let i = 0; i < 64; i++) {
    bits.push((full[i >> 3] >> (7 - (i & 7))) & 1);
  }
  return bits;
}

function blendPixel(png, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height || alpha <= 0) return;
  const idx = (png.width * y + x) << 2;
  if (alpha >= 1) {
    png.data[idx] = r;
    png.data[idx + 1] = g;
    png.data[idx + 2] = b;
    png.data[idx + 3] = 255;
    return;
  }
  const inv = 1 - alpha;
  png.data[idx] = Math.round(r * alpha + png.data[idx] * inv);
  png.data[idx + 1] = Math.round(g * alpha + png.data[idx + 1] * inv);
  png.data[idx + 2] = Math.round(b * alpha + png.data[idx + 2] * inv);
  png.data[idx + 3] = 255;
}

function fillCircle(png, cx, cy, radius, color) {
  const minX = Math.max(0, Math.floor(cx - radius - 1));
  const maxX = Math.min(png.width - 1, Math.ceil(cx + radius + 1));
  const minY = Math.max(0, Math.floor(cy - radius - 1));
  const maxY = Math.min(png.height - 1, Math.ceil(cy + radius + 1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const coverage = Math.max(0, Math.min(1, radius + 0.5 - dist));
      if (coverage > 0) blendPixel(png, x, y, color[0], color[1], color[2], coverage);
    }
  }
}

function drawArcDash(png, cx, cy, ringRadius, halfThickness, startAngle, endAngle, color) {
  const outer = ringRadius + halfThickness + 1.5;
  const minX = Math.max(0, Math.floor(cx - outer));
  const maxX = Math.min(png.width - 1, Math.ceil(cx + outer));
  const minY = Math.max(0, Math.floor(cy - outer));
  const maxY = Math.min(png.height - 1, Math.ceil(cy + outer));

  const norm = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const sNorm = norm(startAngle);
  const span = endAngle - startAngle;

  const sx = cx + Math.cos(startAngle) * ringRadius;
  const sy = cy + Math.sin(startAngle) * ringRadius;
  const ex = cx + Math.cos(endAngle) * ringRadius;
  const ey = cy + Math.sin(endAngle) * ringRadius;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const distFromCenter = Math.hypot(dx, dy);
      if (Math.abs(distFromCenter - ringRadius) > halfThickness + 1.2) continue;

      const rel = norm(Math.atan2(dy, dx) - sNorm);
      const distToStroke = rel <= span
        ? Math.abs(distFromCenter - ringRadius)
        : Math.min(Math.hypot(x + 0.5 - sx, y + 0.5 - sy), Math.hypot(x + 0.5 - ex, y + 0.5 - ey));

      const coverage = Math.max(0, Math.min(1, halfThickness + 0.5 - distToStroke));
      if (coverage > 0) blendPixel(png, x, y, color[0], color[1], color[2], coverage);
    }
  }
}

function sampleBilinear(src, sx, sy) {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
  const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;

  const p00 = (src.width * y0 + x0) << 2;
  const p10 = (src.width * y0 + x1) << 2;
  const p01 = (src.width * y1 + x0) << 2;
  const p11 = (src.width * y1 + x1) << 2;

  const out = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const top = src.data[p00 + c] * (1 - fx) + src.data[p10 + c] * fx;
    const bottom = src.data[p01 + c] * (1 - fx) + src.data[p11 + c] * fx;
    out[c] = top * (1 - fy) + bottom * fy;
  }
  return out;
}

function drawCircularLogo(png, logo, cx, cy, badgeRadius) {
  const minX = Math.max(0, Math.floor(cx - badgeRadius - 1));
  const maxX = Math.min(png.width - 1, Math.ceil(cx + badgeRadius + 1));
  const minY = Math.max(0, Math.floor(cy - badgeRadius - 1));
  const maxY = Math.min(png.height - 1, Math.ceil(cy + badgeRadius + 1));
  const diameter = badgeRadius * 2;
  const cropMargin = 0.08;
  const cropSpan = 1 - cropMargin * 2;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);
      const mask = Math.max(0, Math.min(1, badgeRadius + 0.5 - dist));
      if (mask <= 0) continue;
      const u = cropMargin + ((dx + badgeRadius) / diameter) * cropSpan;
      const v = cropMargin + ((dy + badgeRadius) / diameter) * cropSpan;
      const [r, g, b, a] = sampleBilinear(logo, u * (logo.width - 1), v * (logo.height - 1));
      blendPixel(png, x, y, r, g, b, (a / 255) * mask);
    }
  }
}

// Ring radii as fractions of discRadius (shared contract with src/circle-decoder.js)
export const RING_FRACTIONS = [0.42, 0.54, 0.66, 0.78, 0.90];
export const RING_FRACTIONS_6 = [0.38, 0.48, 0.58, 0.68, 0.78, 0.90];
export const SECTORS = 16;

export async function renderTicketQr(token, schedule) {
  const bits = payloadBitsForToken(token);
  const ringCode = schedule && scheduleRingCode(tokenToCodeHex(token), schedule);
  const png = new PNG({ width: CANVAS_SIZE, height: CANVAS_SIZE });

  // Pure white outer background
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 255;
    png.data[i + 1] = 255;
    png.data[i + 2] = 255;
    png.data[i + 3] = 255;
  }

  const cx = CANVAS_SIZE / 2;
  const cy = CANVAS_SIZE / 2;
  const discRadius = CANVAS_SIZE / 2 - 16;
  const fractions = ringCode ? RING_FRACTIONS_6 : RING_FRACTIONS;

  // 1. Single seamless dark circular disc
  fillCircle(png, cx, cy, discRadius, COLOR_DARK_DISC);

  // 2. Four inner concentric data rings (16 sectors x 4 rings = 64 bits)
  const step = (Math.PI * 2) / SECTORS;
  const baseAngle = -Math.PI / 2; // 12 o'clock
  const halfThickness = discRadius * (ringCode ? 0.026 : 0.032);

  for (let ring = 0; ring < 4; ring++) {
    const r = discRadius * fractions[ring];
    const gap = Math.max(0.08, 0.135 - ring * 0.014);
    let s = 0;
    while (s < SECTORS) {
      const bit = bits[ring * SECTORS + s];
      let runEnd = s + 1;
      while (runEnd < SECTORS && runEnd - s < 3 && bits[ring * SECTORS + runEnd] === bit) {
        runEnd++;
      }
      const startA = baseAngle + s * step + gap;
      const endA = baseAngle + runEnd * step - gap;
      drawArcDash(png, cx, cy, r, halfThickness, startA, endA, bit ? COLOR_WHITE : COLOR_GREY_DASH);
      s = runEnd;
    }
  }

  // 3. Orientation ring (Ring 4): 12-o'clock MIU Burgundy anchor + balanced white/grey dashes
  const anchorR = discRadius * fractions[4];
  const anchorGap = 0.075;
  drawArcDash(png, cx, cy, anchorR, halfThickness * 1.08, baseAngle + anchorGap, baseAngle + step - anchorGap, COLOR_SYNC_RED);

  let s = 1;
  while (s < SECTORS) {
    const bit = bits[(s * 3 + 5) % 64];
    let runEnd = s + 1;
    while (runEnd < SECTORS && runEnd - s < 2 && bits[(runEnd * 3 + 5) % 64] === bit) {
      runEnd++;
    }
    const startA = baseAngle + s * step + anchorGap;
    const endA = baseAngle + runEnd * step - anchorGap;
    drawArcDash(png, cx, cy, anchorR, halfThickness, startA, endA, bit ? COLOR_WHITE : COLOR_GREY_DASH);
    s = runEnd;
  }

  // 4. Outermost 6th ring (Schedule Ring): exact same white/grey capsule style inside the same dark disc
  if (ringCode) {
    const ringStep = (Math.PI * 2) / SCHEDULE_RING_SECTORS;
    const ringRadius = discRadius * fractions[5];
    const ringGap = ringStep * 0.24;
    const ringBits = [...ringCode].flatMap(value => {
      const digit = Number.parseInt(value, 16);
      return [3, 2, 1, 0].map(bit => (digit >> bit) & 1);
    });
    let sector = 0;
    while (sector < SCHEDULE_RING_SECTORS) {
      const bit = ringBits[sector];
      let runEnd = sector + 1;
      while (runEnd < SCHEDULE_RING_SECTORS && runEnd - sector < 3 && ringBits[runEnd] === bit) {
        runEnd++;
      }
      const startA = baseAngle + sector * ringStep + ringGap;
      const endA = baseAngle + runEnd * ringStep - ringGap;
      drawArcDash(png, cx, cy, ringRadius, halfThickness, startA, endA, bit ? COLOR_WHITE : COLOR_GREY_DASH);
      sector = runEnd;
    }
  }

  // 5. Clean white circle in the center with the red MIU logo inside
  const centerCircleRadius = discRadius * (ringCode ? 0.265 : 0.285);
  fillCircle(png, cx, cy, centerCircleRadius, COLOR_WHITE);
  const logo = await loadLogo();
  if (logo) drawCircularLogo(png, logo, cx, cy, centerCircleRadius - 4);

  return PNG.sync.write(png);
}
