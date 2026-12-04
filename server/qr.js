import { readFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';

const LOGO_URL = new URL('../public/brand/miu-mark-192.png', import.meta.url);
const QUIET_MODULES = 4;
const MODULE_SCALE = 12;

const COLOR_WHITE = [255, 255, 255, 255];
const COLOR_NAVY = [27, 35, 64, 255];      // #1b2340 (MIU Navy)
const COLOR_BURGUNDY = [142, 27, 44, 255]; // #8e1b2c (MIU Burgundy)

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

function drawFinder(png, originCol, originRow, scale) {
  const left = (originCol + QUIET_MODULES) * scale;
  const top = (originRow + QUIET_MODULES) * scale;
  fillRoundedRect(png, left, top, 7 * scale, 7 * scale, scale * 0.45, COLOR_NAVY);
  fillRoundedRect(png, left + scale, top + scale, 5 * scale, 5 * scale, scale * 0.3, COLOR_WHITE);
  fillRoundedRect(png, left + 2 * scale, top + 2 * scale, 3 * scale, 3 * scale, scale * 0.25, COLOR_NAVY);
}

function drawAlignment(png, centerCol, centerRow, scale) {
  const left = (centerCol - 2 + QUIET_MODULES) * scale;
  const top = (centerRow - 2 + QUIET_MODULES) * scale;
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
  const totalPx = (size + QUIET_MODULES * 2) * MODULE_SCALE;
  const png = new PNG({ width: totalPx, height: totalPx });

  // Fill pure white background & quiet zone
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 255;
    png.data[i + 1] = 255;
    png.data[i + 2] = 255;
    png.data[i + 3] = 255;
  }

  const center = totalPx / 2;
  const matrixPx = size * MODULE_SCALE;
  // Keep logo circle safely within ~19% of QR matrix width (well inside 30% H-level recovery)
  const whiteCircleRadius = matrixPx * 0.096;
  const logoRadius = whiteCircleRadius - Math.max(4, Math.round(MODULE_SCALE * 0.38));
  const dotRadius = MODULE_SCALE * 0.47;
  const moduleClearance = whiteCircleRadius + MODULE_SCALE * 0.2;

  // Draw rounded dots for all non-finder, non-alignment data modules outside the center circle
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!qr.modules.get(row, col) || isFinderModule(row, col, size) || isAlignmentModule(row, col, size)) continue;
      const mx = (col + QUIET_MODULES + 0.5) * MODULE_SCALE;
      const my = (row + QUIET_MODULES + 0.5) * MODULE_SCALE;
      if (Math.hypot(mx - center, my - center) < moduleClearance) continue;
      fillCircle(png, mx, my, dotRadius, COLOR_NAVY);
    }
  }

  // Draw the three standard corner finder patterns and alignment pattern cleanly
  drawFinder(png, 0, 0, MODULE_SCALE);
  drawFinder(png, size - 7, 0, MODULE_SCALE);
  drawFinder(png, 0, size - 7, MODULE_SCALE);
  if (size >= 25) drawAlignment(png, size - 7, size - 7, MODULE_SCALE);

  // Draw small white circle and burgundy MIU badge in the center
  fillCircle(png, center, center, whiteCircleRadius, COLOR_WHITE);
  const logo = await loadLogo();
  drawCircularLogo(png, logo, center, center, logoRadius);

  return PNG.sync.write(png);
}
