import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Download, Home, LayoutGrid, LogOut, Moon, Sun, Ticket } from 'lucide-react';
import '@fontsource-variable/inter';
import './styles.css';
import { api } from './api.js';
import { getPush } from './integrations.js';
import { ErrorNote } from './components.jsx';
import SiteFooter from './SiteFooter.jsx';
import { AccountMenu } from './Profile.jsx';
import NotificationPrompt, { postponeNotifications, shouldOfferNotifications } from './NotificationPrompt.jsx';
import { homeFor, Page, readRoute } from './routes.jsx';

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('miu-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [config, setConfig] = useState(null);
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [pushStatus, setPushStatus] = useState('');
  const [pushSdk, setPushSdk] = useState(null);
  const [offerPush, setOfferPush] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [install, setInstall] = useState(null);
  const route = readRoute(window.location.pathname);
  const isCustomer = ['applicant', 'student'].includes(user?.role);
  const canRenderPage = ready || (config && ['welcome', 'sign-in'].includes(route.area));

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('miu-theme', theme); }, [theme]);
  useEffect(() => {
    api('/config').then(setConfig).catch(error => setNotice(error.message));
    api('/session').then(session => setUser(session.user))
      .catch(error => setNotice(error.message)).finally(() => setReady(true));
    const canInstall = event => { event.preventDefault(); setInstall(event); };
    const installed = () => setInstall(null);
    window.addEventListener('beforeinstallprompt', canInstall);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', canInstall);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  useEffect(() => {
    if (!config?.pushAppId || !isCustomer || !window.isSecureContext || !('Notification' in window)) return;
    let active = true;
    getPush(config.pushAppId).then(async sdk => {
      if (!active || !sdk.Notifications.isPushSupported()) return;
      setPushSdk(sdk);
      setOfferPush(shouldOfferNotifications(sdk));
      if (sdk.User.PushSubscription.optedIn) {
        const { alias } = await api('/push');
        if (active) await sdk.login(alias);
      }
    })
      .catch(error => { if (active) setNotice(error.message); });
    return () => { active = false; };
  }, [config?.pushAppId, isCustomer]);

  async function enablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setNotice('');
    try {
      if (!pushSdk.Notifications.permission) await pushSdk.Notifications.requestPermission();
      if (!pushSdk.Notifications.permission) {
        postponeNotifications();
        setOfferPush(false);
        setPushStatus(pushSdk.Notifications.permissionNative === 'denied' ? 'Notifications are blocked in your browser settings.' : 'Notifications are still off.');
        return;
      }
      const { alias } = await api('/push');
      await pushSdk.login(alias);
      await pushSdk.User.PushSubscription.optIn();
      setOfferPush(false);
      setPushStatus('Queue notifications enabled.');
    } catch (error) { setNotice(error.message); }
    finally { setPushBusy(false); }
  }

  async function logout() {
    setNotice('');
    try {
      if (pushSdk) await pushSdk.logout().catch(() => {});
      await api('/session/logout', 'POST');
      window.location.replace('/');
    } catch (error) { setNotice(error.message); }
  }

  const home = user ? homeFor(user.role) : '/';

  return <>
    <header className="top"><div className="shell top-inner">
      <a className="brand" href={home} aria-label="MIU Smart Queue home">
        <img src={theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp'} alt="" />
      </a>
      <div className="top-actions">
        {install && <button className="icon-button" aria-label="Install app" title="Install app" onClick={async () => { await install.prompt(); setInstall(null); }}><Download size={19} /></button>}
        <button className="icon-button" aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</button>
        {(isCustomer || user?.role === 'admin') && <AccountMenu user={user} logout={logout} enablePush={pushSdk ? enablePush : null} />}
        {user && !isCustomer && user.role !== 'admin' && <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={19} /></button>}
      </div>
    </div></header>
    <main className="shell">
      <ErrorNote message={notice} />
      {offerPush && <NotificationPrompt busy={pushBusy} onAllow={enablePush} onLater={() => {
        postponeNotifications();
        setOfferPush(false);
      }} />}
      {pushStatus && <p role="status">{pushStatus}</p>}
      {ready && isCustomer && <nav className="customer-nav" aria-label="Smart Queue">
        <a href="/home" aria-current={route.area === 'home' ? 'page' : undefined}><Home size={19} /> Home</a>
        <a href="/tickets" aria-current={route.area === 'tickets' ? 'page' : undefined}><Ticket size={19} /> My tickets</a>
        <a href="/services" aria-current={route.area === 'services' ? 'page' : undefined}><LayoutGrid size={19} /> Services</a>
      </nav>}
      {canRenderPage ? <Page route={route} user={user} config={config} theme={theme} /> : <p>Loading Smart Queue…</p>}
    </main>
    <SiteFooter theme={theme} home={home} />
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const workers = navigator.serviceWorker;
  const hadController = Boolean(workers.controller);
  workers.addEventListener('controllerchange', () => {
    if (hadController) window.location.reload();
  }, { once: true });
  window.addEventListener('load', async () => {
    try {
      const registration = await workers.register('/app-worker.js', { updateViaCache: 'none' });
      const checkForUpdate = () => registration.update().catch(console.error);
      checkForUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
    } catch (error) { console.error(error); }
  });
}
