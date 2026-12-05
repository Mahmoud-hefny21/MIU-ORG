import { campusImageUrl } from './media.js';
import { createPush } from './push.js';

export function pushSettings(env) {
  return { appId: env.ONESIGNAL_APP_ID, apiKey: env.ONESIGNAL_API_KEY, secret: env.ONESIGNAL_ALIAS_SECRET, url: env.PUBLIC_URL };
}

export function clientConfig(env) {
  return {
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || null,
    pushAppId: createPush(pushSettings(env)).config,
    campusImage: campusImageUrl(env),
  };
}
