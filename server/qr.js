import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';

const LOGO_URL = new URL('../public/brand/miu-mark-192.png', import.meta.url);
const CANVAS_SIZE = 640;

const COLOR_WHITE = [255, 255, 255, 255];
const COLOR_DARK_DISC = [26, 29, 36, 255];   // Sleek dark charcoal circular badge
const COLOR_RING_GREY = [138, 144, 158, 255]; // Soft grey concentric dashes
const COLOR_NAVY = [27, 35, 64, 255];         // #1b2340 (MIU Navy)
const COLOR_BURGUNDY = [142, 27, 44, 255];    // #8e1b2c (MIU Burgundy)

let cachedLogo = null;

async function loadLogo() {
  if (!cachedLogo) {
    const raw = await readFile(LOGO_URL);
    cachedLogo = PNG.sync.read(raw);
  }
  return cachedLogo;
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

function fillRoundedRect(png, left, top, width, height, radius, color) {
  const r = Math.min(radius, width / 2, height / 2);
  const minX = Math.max(0, Math.floor(left - 1));
  const maxX = Math.min(png.width - 1, Math.ceil(left + width + 1));
  const minY = Math.max(0, Math.floor(top - 1));
  const maxY = Math.min(png.height - 1, Math.ceil(top + height + 1));
  const innerLeft = left + r;
  const innerRight = left + width - r;
  const innerTop = top + r;
  const innerBottom = top + height - r;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = px < innerLeft ? innerLeft - px : px > innerRight ? px - innerRight : 0;
      const dy = py < innerTop ? innerTop - py : py > innerBottom ? py - innerBottom : 0;
      const dist = Math.hypot(dx, dy);
      const coverage = Math.max(0, Math.min(1, r + 0.5 - dist));
      if (coverage > 0) blendPixel(png, x, y, color[0], color[1], color[2], coverage);
    }
  }
}

function drawArcDash(png, cx, cy, ringRadius, halfThickness, startAngle, endAngle, color) {
  const outer = ringRadius + halfThickness + 1;
  const minX = Math.max(0, Math.floor(cx - outer));
  const maxX = Math.min(png.width - 1, Math.ceil(cx + outer));
  const minY = Math.max(0, Math.floor(cy - outer));
  const maxY = Math.min(png.height - 1, Math.ceil(cy + outer));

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

      let angle = Math.atan2(dy, dx);
      if (angle < 0) angle += Math.PI * 2;
      // Handle wrap-around cleanly
      let inSpan = angle >= startAngle && angle <= endAngle;
      if (!inSpan && endAngle > Math.PI * 2) {
        inSpan = angle + Math.PI * 2 >= startAngle && angle + Math.PI * 2 <= endAngle;
      }

      let distToStroke;
      if (inSpan) {
        distToStroke = Math.abs(distFromCenter - ringRadius);
      } else {
        distToStroke = Math.min(Math.hypot(x + 0.5 - sx, y + 0.5 - sy), Math.hypot(x + 0.5 - ex, y + 0.5 - ey));
      }

      const coverage = Math.max(0, Math.min(1, halfThickness + 0.5 - distToStroke));
      if (coverage > 0) blendPixel(png, x, y, color[0], color[1], color[2], coverage);
    }
  }
}

function seededRandom(seedBytes) {
  let offset = 0;
  return () => {
    const val = seedBytes[offset % seedBytes.length];
    offset++;
    return val / 256;
  };
}

function drawConcentricDashFrame(png, cx, cy, discRadius, token) {
  // Outer dark circular badge
  fillCircle(png, cx, cy, discRadius, COLOR_DARK_DISC);

  const hash = createHash('sha256').update(token).digest();
  const nextRand = seededRandom(hash);

  // 5 concentric circular dash rings (drawn before the inner white rounded QR card so inner rings neatly frame the card)
  const rings = [
    { radius: discRadius - 14, halfThickness: 4.5, segments: 12 },
    { radius: discRadius - 30, halfThickness: 4.5, segments: 14 },
    { radius: discRadius - 46, halfThickness: 4.5, segments: 12 },
    { radius: discRadius - 62, halfThickness: 4.2, segments: 11 },
    { radius: discRadius - 78, halfThickness: 4.0, segments: 10 },
  ];

  const palette = [COLOR_WHITE, COLOR_WHITE, COLOR_RING_GREY, COLOR_BURGUNDY];

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const { radius, halfThickness, segments } = rings[rIdx];
    const step = (Math.PI * 2) / segments;
    let cursor = nextRand() * Math.PI * 2;
    for (let s = 0; s < segments; s++) {
      const gap = 0.13 + nextRand() * 0.08;
      const span = Math.max(0.08, step - gap - nextRand() * 0.08);
      const color = palette[Math.floor(nextRand() * palette.length)];
      const start = cursor % (Math.PI * 2);
      drawArcDash(png, cx, cy, radius, halfThickness, start, start + span, color);
      cursor += step;
    }
  }
}

function isFinderModule(row, col, size) {
  const topLeft = row < 7 && col < 7;
  const topRight = row < 7 && col >= size - 7;
  const bottomLeft = row >= size - 7 && col < 7;
  return topLeft || topRight || bottomLeft;
}

function isAlignmentModule(row, col, size) {
  if (size < 25) return false;
  return Math.abs(row - (size - 7)) <= 2 && Math.abs(col - (size - 7)) <= 2;
}

function drawFinder(png, originX, originY, originCol, originRow, scale) {
  const left = originX + originCol * scale;
  const top = originY + originRow * scale;
  fillRoundedRect(png, left, top, 7 * scale, 7 * scale, scale * 0.55, COLOR_NAVY);
  fillRoundedRect(png, left + scale, top + scale, 5 * scale, 5 * scale, scale * 0.35, COLOR_WHITE);
  fillRoundedRect(png, left + 2 * scale, top + 2 * scale, 3 * scale, 3 * scale, scale * 0.25, COLOR_NAVY);
}

function drawAlignment(png, originX, originY, centerCol, centerRow, scale) {
  const left = originX + (centerCol - 2) * scale;
  const top = originY + (centerRow - 2) * scale;
  fillRoundedRect(png, left, top, 5 * scale, 5 * scale, scale * 0.35, COLOR_NAVY);
  fillRoundedRect(png, left + scale, top + scale, 3 * scale, 3 * scale, scale * 0.2, COLOR_WHITE);
  fillRoundedRect(png, left + 2 * scale, top + 2 * scale, scale, scale, scale * 0.2, COLOR_NAVY);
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

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);
      const mask = Math.max(0, Math.min(1, badgeRadius + 0.5 - dist));
      if (mask <= 0) continue;
      const u = (dx + badgeRadius) / diameter;
      const v = (dy + badgeRadius) / diameter;
      const [r, g, b, a] = sampleBilinear(logo, u * (logo.width - 1), v * (logo.height - 1));
      blendPixel(png, x, y, r, g, b, (a / 255) * mask);
    }
  }
}

export async function renderTicketQr(token) {
  const qr = QRCode.create(token, { errorCorrectionLevel: 'H' });
  const size = qr.modules.size;
  const png = new PNG({ width: CANVAS_SIZE, height: CANVAS_SIZE });

  // Fill clean white background
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 255;
    png.data[i + 1] = 255;
    png.data[i + 2] = 255;
    png.data[i + 3] = 255;
  }

  const center = CANVAS_SIZE / 2;
  const discRadius = CANVAS_SIZE / 2 - 12;

  // 1. Draw the outer circular concentric-dash frame
  drawConcentricDashFrame(png, center, center, discRadius, token);

  // 2. Carve a crisp dark breathing border + pure-white rounded card for the real QR quiet zone
  const moduleScale = Math.floor(308 / size); // 8px for 37-module UUID H-level QR -> 296px matrix
  const matrixPx = size * moduleScale;
  const quietPx = Math.max(24, moduleScale * 3);
  const cardSize = matrixPx + quietPx * 2;
  const cardOrigin = (CANVAS_SIZE - cardSize) / 2;

  fillRoundedRect(png, cardOrigin - 9, cardOrigin - 9, cardSize + 18, cardSize + 18, 28, COLOR_DARK_DISC);
  fillRoundedRect(png, cardOrigin, cardOrigin, cardSize, cardSize, 22, COLOR_WHITE);

  const originX = (CANVAS_SIZE - matrixPx) / 2;
  const originY = (CANVAS_SIZE - matrixPx) / 2;

  // 3. Draw horizontal rounded dashes for contiguous runs of QR data modules
  const whiteCircleRadius = matrixPx * 0.105;
  const logoRadius = whiteCircleRadius - 4;
  const moduleClearance = whiteCircleRadius + moduleScale * 0.25;
  const dashInset = moduleScale * 0.08;
  const dashHeight = moduleScale - dashInset * 2;
  const dashRadius = dashHeight / 2;

  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      const canDraw = c => {
        if (!qr.modules.get(row, c) || isFinderModule(row, c, size) || isAlignmentModule(row, c, size)) return false;
        const mx = originX + (c + 0.5) * moduleScale;
        const my = originY + (row + 0.5) * moduleScale;
        return Math.hypot(mx - center, my - center) >= moduleClearance;
      };
      if (!canDraw(col)) {
        col++;
        continue;
      }
      const startCol = col;
      while (col < size && canDraw(col)) col++;
      const runLen = col - startCol;
      const left = originX + startCol * moduleScale + dashInset;
      const top = originY + row * moduleScale + dashInset;
      const width = runLen * moduleScale - dashInset * 2;
      fillRoundedRect(png, left, top, width, dashHeight, dashRadius, COLOR_NAVY);
    }
  }

  // 4. Draw the three corner finder patterns and bottom-right alignment pattern cleanly
  drawFinder(png, originX, originY, 0, 0, moduleScale);
  drawFinder(png, originX, originY, size - 7, 0, moduleScale);
  drawFinder(png, originX, originY, 0, size - 7, moduleScale);
  if (size >= 25) drawAlignment(png, originX, originY, size - 7, size - 7, moduleScale);

  // 5. Draw the small white circle + burgundy MIU badge in the exact center
  fillCircle(png, center, center, whiteCircleRadius, COLOR_WHITE);
  const logo = await loadLogo();
  drawCircularLogo(png, logo, center, center, logoRadius);

  return PNG.sync.write(png);
}
