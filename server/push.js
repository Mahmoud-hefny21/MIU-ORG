import { createHmac } from 'node:crypto';

export function createPush({ appId, apiKey, secret, url }) {
  const enabled = Boolean(appId && apiKey && secret?.length >= 32 && url);
  const alias = id => createHmac('sha256', secret).update(id).digest('hex');
  return {
    config: enabled ? appId : null,
    alias: id => enabled ? alias(id) : null,
    async queueCalled(ticket) {
      if (!enabled || !ticket) return;
      const result = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: { Authorization: 'Key ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          app_id: appId, include_aliases: { external_id: [alias(ticket.accountId)] }, target_channel: 'push',
          headings: { en: 'MIU Smart Queue' }, contents: { en: 'Your ticket has been called. Open Smart Queue for details.' },
          url, idempotency_key: ticket.id,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!result.ok) throw new Error('Push delivery returned ' + result.status);
    },
  };
}
