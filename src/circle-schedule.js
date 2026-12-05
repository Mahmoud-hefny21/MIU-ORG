export const SCHEDULE_RING_RADIUS = 1.09;
export const SCHEDULE_RING_SECTORS = 40;
const epoch = Date.UTC(2000, 0, 1);

export function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

export function scheduleRingCode(code, { day, start }) {
  const days = (Date.parse(day + 'T00:00:00Z') - epoch) / 86400000;
  const [hour, minute] = start?.split(':').map(Number) ?? [];
  if (!Number.isInteger(days) || days < 0 || days >= 2 ** 17 ||
    !Number.isInteger(hour) || hour < 0 || hour >= 24 || !Number.isInteger(minute) || minute < 0 || minute >= 60) return null;
  const packed = (days * 2048 + hour * 60 + minute).toString(16).padStart(7, '0');
  const bytes = (code + '0' + packed).match(/../g).map(byte => Number.parseInt(byte, 16));
  const checksum = (crc16(bytes) & 0xfff).toString(16).padStart(3, '0');
  return packed + checksum;
}

// A zero minute field encodes a booking date without an appointment time.
export const bookingDateRingCode = (code, day) => scheduleRingCode(code, { day, start: '00:00' });

export function isScheduleRingCode(code, ring) {
  const packed = Number.parseInt(ring.slice(0, 7), 16);
  const minutes = packed % 2048;
  const day = new Date(epoch + Math.floor(packed / 2048) * 86400000).toISOString().slice(0, 10);
  const start = [Math.floor(minutes / 60), minutes % 60].map(value => String(value).padStart(2, '0')).join(':');
  return scheduleRingCode(code, { day, start }) === ring;
}
