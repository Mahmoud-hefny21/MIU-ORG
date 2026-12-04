import { Bell } from 'lucide-react';
import './notification-prompt.css';

const reminderKey = 'miu-push-reminder-at';
const reminderDelay = 7 * 24 * 60 * 60 * 1000;
let nextReminder = 0;

export function shouldOfferNotifications(sdk) {
  try { nextReminder = Math.max(nextReminder, Number(localStorage.getItem(reminderKey)) || 0); }
  catch { /* Keep the reminder for the current page if storage is unavailable. */ }
  return sdk.Notifications.isPushSupported() &&
    sdk.Notifications.permissionNative !== 'denied' && !sdk.User.PushSubscription.optedIn &&
    Date.now() >= nextReminder;
}

export function postponeNotifications() {
  nextReminder = Date.now() + reminderDelay;
  try { localStorage.setItem(reminderKey, String(nextReminder)); }
  catch { /* The current page still respects the dismissal. */ }
}

export default function NotificationPrompt({ onAllow, onLater, busy }) {
  return <section className="notification-prompt panel" aria-labelledby="notification-prompt-title">
    <span className="icon-box"><Bell size={20} /></span>
    <div><h2 id="notification-prompt-title">Queue notifications</h2><p>Get an alert on this device when staff call your ticket.</p></div>
    <div className="notification-actions">
      <button type="button" className="button primary" disabled={busy} onClick={onAllow}>Allow notifications</button>
      <button type="button" className="button secondary" disabled={busy} onClick={onLater}>Not now</button>
    </div>
  </section>;
}
