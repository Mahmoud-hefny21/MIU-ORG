export function campusImageUrl(env) {
  let cloudName = env.CLOUDINARY_CLOUD_NAME?.trim();
  if (!cloudName && env.CLOUDINARY_URL) {
    try {
      const url = new URL(env.CLOUDINARY_URL);
      if (url.protocol === 'cloudinary:') cloudName = url.hostname;
    } catch {
      return null;
    }
  }
  const publicId = env.CLOUDINARY_CAMPUS_PUBLIC_ID?.trim();
  if (!cloudName || !/^[a-z0-9_-]+$/i.test(cloudName) || !publicId) return null;

  const segments = publicId.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || /[\\?#]/.test(segment))) return null;
  return 'https://res.cloudinary.com/' + cloudName + '/image/upload/f_auto,q_auto,w_1440/v1/' +
    segments.map(encodeURIComponent).join('/');
}

const defaultBrandCloud = "dksecydgj";
const brandAssets = new Set([
  'miu-campus-wide.png', 'miu-campus.jpg', 'miu-logo-color.webp', 'miu-logo-white.png',
  'miu-mark-192.png', 'miu-mark-512.png', 'miu-pwa-logo-192.png', 'miu-pwa-logo-512.png',
]);

export function brandImageUrl(env, filename) {
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim() || defaultBrandCloud;
  if (!cloudName || !/^[a-z0-9_-]+$/i.test(cloudName) || !brandAssets.has(filename)) return null;
  return 'https://res.cloudinary.com/' + cloudName + '/image/upload/miu-smart-queue/brand/' + filename;
}
