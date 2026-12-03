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
