import { createHmac } from 'node:crypto';

export function createPush({ appId, apiKey, secret, url }) {
  const enabled = Boolean(appId && apiKey && secret?.length >= 32 && url);
  const alias = id => createHmac('sha256', secret).update(id).digest('hex');
  async function send(ids, heading, message, idempotencyKey, destination) {
    if (!enabled || !ids.length) return;
    const result = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: { Authorization: 'Key ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: appId, include_aliases: { external_id: ids.map(alias) }, target_channel: 'push',
        headings: { en: heading }, contents: { en: message },
        url: new URL(destination, url).href, idempotency_key: idempotencyKey,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw new Error('Push delivery returned ' + result.status);
  }
  return {
    config: enabled ? appId : null,
    alias: id => enabled ? alias(id) : null,
    async queueCalled(ticket) {
      if (ticket?.accountId) await send([ticket.accountId], 'MIU Smart Queue',
        'Your ticket has been called. Open Smart Queue for details.', ticket.callNoticeId ?? ticket.id, '');
    },
    admissionsNotice: (ids, notice) => send(ids, 'MIU Admissions', 'Open your Admissions workspace for an update.', notice.id, '/admissions'),
  };
}
