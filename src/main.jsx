import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Download, Home, LayoutGrid, LogOut, Moon, Sun, Ticket } from 'lucide-react';
import '@fontsource-variable/inter';
import './styles.css';
import { api } from './api.js';
import { getPush } from './integrations.js';
import { ErrorNote, LoadingScreen } from './components.jsx';
import SiteFooter from './SiteFooter.jsx';
import { AccountMenu } from './Profile.jsx';
import NotificationPrompt, { postponeNotifications, shouldOfferNotifications } from './NotificationPrompt.jsx';
import { homeFor, Page, readRoute } from './routes.jsx';
import { roleLabels } from './role-labels.js';

function initialTheme() {
  try {
    const saved = localStorage.getItem('miu-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* Storage can be disabled by browser settings. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [config, setConfig] = useState(null);
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [notice, setNotice] = useState('');
  const [pushStatus, setPushStatus] = useState('');
  const [pushSdk, setPushSdk] = useState(null);
  const [offerPush, setOfferPush] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [install, setInstall] = useState(null);
  const route = readRoute(window.location.pathname);
  const isCustomer = ['applicant', 'student'].includes(user?.role);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('miu-theme', theme); }
    catch { /* The current page can still use the selected theme. */ }
  }, [theme]);
  useEffect(() => {
    let active = true;
    Promise.all([api('/config'), api('/session')]).then(([config, session]) => {
      if (!active) return;
      const { user } = session;
      const validSession = user === null || (typeof user?.name === 'string' && typeof user.role === 'string');
      if (Array.isArray(config) || !validSession) {
        throw new Error('The server returned an invalid startup response. Try again.');
      }
      setConfig(config);
      setUser(user);
      setReady(true);
    }).catch(error => { if (active) setStartupError(error.message); });
    return () => { active = false; };
  }, [startupAttempt]);
  useEffect(() => {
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
    if (!config?.pushAppId || !isCustomer || user?.testRole || !window.isSecureContext || !('Notification' in window)) return;
    let active = true;
    getPush(config.pushAppId).then(async sdk => {
      if (!active || !sdk.Notifications.isPushSupported()) return;
      // OneSignal can expose a class, which React would otherwise call as a state updater.
      setPushSdk(() => sdk);
      setOfferPush(shouldOfferNotifications(sdk));
      if (sdk.User.PushSubscription.optedIn) {
        const { alias } = await api('/push');
        if (active) await sdk.login(alias);
      }
    })
      .catch(error => { if (active) setNotice(error.message); });
    return () => { active = false; };
  }, [config?.pushAppId, isCustomer, user?.testRole]);

  async function switchTestRole(role) {
    if (switchingRole) return;
    setSwitchingRole(true);
    setNotice('');
    try {
      const { user } = await api('/session/test-role', 'POST', { role });
      window.location.replace(homeFor(user.role));
    } catch (error) {
      setNotice(error.message);
      setSwitchingRole(false);
    }
  }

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
        {(isCustomer || user?.role === 'admin' || user?.canTestRoles) && <AccountMenu
          user={user} logout={logout} enablePush={pushSdk ? enablePush : null}
          switchTestRole={user.canTestRoles ? switchTestRole : null} switchingRole={switchingRole}
        />}
        {user && !isCustomer && user.role !== 'admin' && !user.canTestRoles && <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={19} /></button>}
      </div>
    </div></header>
    <main className="shell">
      <ErrorNote message={notice} />
      {user?.testRole && <div className="local-test-banner">
        <strong>Local test · {roleLabels[user.testRole]}</strong>
        <button type="button" className="text-button" disabled={switchingRole} onClick={() => switchTestRole(null)}>Exit test mode</button>
      </div>}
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
      {startupError && <section className="stack" aria-label="Connection problem">
        <ErrorNote message={startupError} />
        <button className="button primary" type="button" onClick={() => {
          setStartupError('');
          setStartupAttempt(attempt => attempt + 1);
        }}>Try again</button>
      </section>}
      {(ready || route.area === 'help') && <Page route={route} user={user} config={config} theme={theme} />}
      {!ready && !startupError && route.area !== 'help' && <LoadingScreen label="Loading MIU Smart Queue…" />}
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
