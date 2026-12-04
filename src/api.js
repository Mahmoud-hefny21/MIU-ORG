import { describeSavedMutation, showSavedToast } from './toast.js';

async function request(path, method = 'GET', body) {
  try {
    return await fetch('/api' + path, {
      method, cache: 'no-store', signal: AbortSignal.timeout(45000),
      ...(method !== 'GET' && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }),
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError'
      ? 'The request took too long. Try again.'
      : 'Could not connect to the server. Try again.', { cause: error });
  }
}

async function readJson(response) {
  let data;
  try {
    data = await response.json();
    if (!data || typeof data !== 'object') throw new TypeError('Expected a JSON object or array.');
  } catch (error) {
    let message = 'The server returned an invalid response. Try again.';
    if (response.status >= 500) message = 'The server is temporarily unavailable. Try again.';
    if (error.name === 'TimeoutError') message = 'The request took too long. Try again.';
    throw Object.assign(new Error(message), { status: response.status });
  }
  if (!response.ok) {
    const message = typeof data.error === 'string' && data.error ? data.error : 'Request failed.';
    throw Object.assign(new Error(message), {
      status: response.status,
      ...(data.code && { code: data.code }),
      ...(data.ticket && { ticket: data.ticket }),
    });
  }
  return data;
}

export async function api(path, method = 'GET', body) {
  const result = await readJson(await request(path, method, body));
  const toast = describeSavedMutation(path, method, body, result);
  if (toast) showSavedToast(toast);
  return result;
}

export async function downloadExcel(path) {
  const response = await request(path);
  if (!response.ok) await readJson(response);
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (response.headers.get('Content-Type')?.split(';')[0] !== mime) {
    throw new Error('The server did not return an Excel file. Try again.');
  }
  const file = await response.blob().catch(error => {
    throw new Error('Could not finish downloading the Excel file. Try again.', { cause: error });
  });
  if (!file.size) throw new Error('The Excel file is empty. Try again.');
  const link = document.createElement('a');
  const url = URL.createObjectURL(file);
  const filename = /\bfilename=(?:"([^"]+)"|([^;\s]+))/i.exec(response.headers.get('Content-Disposition') || '');
  link.href = url;
  link.download = filename?.[1] || filename?.[2] || 'miu-past-reservations.xlsx';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function reservationRequestId() {
  // getRandomValues also works during local HTTP development.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export const time = text => {
  const [hour, minute] = text.split(':').map(Number);
  return (hour % 12 || 12) + ':' + String(minute).padStart(2, '0') + (hour < 12 ? ' AM' : ' PM');
};
export const date = value => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));
export const windowLabel = (start, end) => time(start) + ' – ' + time(end);
