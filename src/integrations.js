let pushPromise;

export function getPush(appId) {
  if (!pushPromise) {
    pushPromise = new Promise((resolve, reject) => {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async sdk => {
        try {
          await sdk.init({
            appId, allowLocalhostAsSecureOrigin: location.hostname === 'localhost',
            serviceWorkerPath: '/push/OneSignalSDKWorker.js', serviceWorkerParam: { scope: '/push/' },
            promptOptions: { slidedown: { prompts: [{ type: 'push', autoPrompt: false }] } },
          });
          resolve(sdk);
        } catch (error) { reject(error); }
      });
      const script = document.createElement('script');
      script.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
      script.onerror = () => reject(new Error('Could not load push notifications.'));
      document.head.append(script);
    }).catch(error => { pushPromise = null; throw error; });
  }
  return pushPromise;
}

let googlePromise;

export function loadGoogle() {
  if (!googlePromise) googlePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    function failed() {
      googlePromise = null;
      script.remove();
      reject(new Error('Could not load Google Sign-In.'));
    }
    script.onload = () => {
      const sdk = window.google?.accounts?.id;
      if (sdk) resolve(sdk);
      else failed();
    };
    script.onerror = failed;
    document.head.appendChild(script);
  });
  return googlePromise;
}
