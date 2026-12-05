import React, { Component, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClipboardCheck, Download, Headphones, Home, LayoutGrid, LogOut, Moon, ScanLine, Sun, Ticket, UserRound, UsersRound } from 'lucide-react';
import '@fontsource-variable/inter';
import './styles.css';
import { api } from './api.js';
import { getPush } from './integrations.js';
import { ErrorNote, ErrorScreen, LoadingScreen, MobileOverflowMenu, ToastViewport } from './components.jsx';
import SiteFooter from './SiteFooter.jsx';
import { AccountMenu } from './Profile.jsx';
import { customerServicesLink, customerTicketsLink } from './Customer.jsx';
import NotificationPrompt, { postponeNotifications, shouldOfferNotifications } from './NotificationPrompt.jsx';
import { homeFor, Page, readRoute } from './routes.jsx';

function initialTheme() {
  try {
    const saved = localStorage.getItem('miu-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* Storage can be disabled by browser settings. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <ErrorScreen
          title="Something went wrong"
          message={this.state.error.message || 'This page could not be displayed.'}
          actionLabel="Reload page"
          onAction={() => window.location.reload()}
          secondaryLabel="Go home"
          secondaryHref="/"
        />
      );
    }
    return this.props.children;
  }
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
  const [install, setInstall] = useState(null);
  const route = readRoute(window.location.pathname);
  const isCustomer = ['applicant', 'student'].includes(user?.role);
  const workspaceRole = user?.role === 'admin' && route.area === 'staff' && ['student', 'applicant'].includes(route.detail)
    ? route.detail : null;
  const workspaceQuery = workspaceRole ? new URLSearchParams(window.location.search) : null;
  const workspaceServices = workspaceQuery?.has('service') || workspaceQuery?.get('view') === 'services';
  const workspaceTickets = workspaceQuery?.get('view') === 'tickets';
  const isUsher = ['outside', 'inside_007', 'inside_oob'].includes(user?.role);
  const hasCustomerNav = isCustomer || isUsher;
  const usherRoleLink = user?.role === 'outside'
    ? { href: '/staff/arrivals', label: 'Arrivals', Icon: ScanLine }
    : isUsher
      ? { href: '/staff/handoff', label: 'Handoffs', Icon: ClipboardCheck }
      : null;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('miu-theme', theme); }
    catch { /* The current page can still use the selected theme. */ }
  }, [theme]);
  useEffect(() => {
    let active = true;
    let timer;
    function load(retries = 2) {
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
      }).catch(error => {
        if (!active) return;
        if (retries > 0 && (error.cause || [502, 503, 504].includes(error.status))) {
          timer = setTimeout(() => load(retries - 1), 1200);
        } else setStartupError(error.message);
      });
    }
    load();
    return () => { active = false; clearTimeout(timer); };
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
    if (!config?.pushAppId || !isCustomer || !window.isSecureContext || !('Notification' in window)) return;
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
        {(hasCustomerNav || user?.role === 'admin') && <AccountMenu
          user={user} logout={logout} enablePush={pushSdk ? enablePush : null}
        />}
        {user && !hasCustomerNav && user.role !== 'admin' && <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={19} /></button>}
      </div>
    </div></header>
    <main className="shell">
      <ErrorNote message={notice} />
      {offerPush && <NotificationPrompt busy={pushBusy} onAllow={enablePush} onLater={() => {
        postponeNotifications();
        setOfferPush(false);
      }} />}
      {pushStatus && <p role="status">{pushStatus}</p>}
      {ready && workspaceRole && <nav className="customer-nav" aria-label="Smart Queue">
        <a href={'/staff/' + workspaceRole} aria-current={!workspaceServices && !workspaceTickets ? 'page' : undefined}><Home size={19} /> Home</a>
        <a href={customerTicketsLink(workspaceRole)} aria-current={workspaceTickets ? 'page' : undefined}><Ticket size={19} /> Tickets</a>
        <a href={customerServicesLink(workspaceRole)} aria-current={workspaceServices ? 'page' : undefined}><LayoutGrid size={19} /> Services</a>
        <MobileOverflowMenu items={[
          { id: 'admin', icon: LayoutGrid, label: 'Admin Dashboard', href: '/staff/overview' },
          { id: 'help', icon: Headphones, label: 'Smart Queue Help', href: '/help' },
        ]} />
      </nav>}
      {ready && hasCustomerNav && (route.area !== 'admissions' || !user.admissions) && <nav className="customer-nav" aria-label="Smart Queue">
        <a href="/home" aria-current={route.area === 'home' ? 'page' : undefined}><Home size={19} /> Home</a>
        <a href="/tickets" aria-current={route.area === 'tickets' ? 'page' : undefined}><Ticket size={19} /> Tickets</a>
        {user.admissions ? (
          <a href="/admissions" aria-current={route.area === 'admissions' ? 'page' : undefined}><UsersRound size={19} /> Team</a>
        ) : usherRoleLink ? (
          <a href={usherRoleLink.href} aria-current={route.area === 'staff' ? 'page' : undefined}><usherRoleLink.Icon size={19} /> {usherRoleLink.label}</a>
        ) : (
          <a href="/services" aria-current={route.area === 'services' ? 'page' : undefined}><LayoutGrid size={19} /> Services</a>
        )}
        {(user.admissions || usherRoleLink) && (
          <a href="/services" className="nav-mobile-overflow" aria-current={route.area === 'services' ? 'page' : undefined}><LayoutGrid size={19} /> Services</a>
        )}
        <MobileOverflowMenu items={[
          ...((user.admissions || usherRoleLink) ? [{ id: 'services', icon: LayoutGrid, label: 'Services', href: '/services', active: route.area === 'services' }] : []),
          { id: 'profile', icon: UserRound, label: 'My Profile', href: '/profile', active: route.area === 'profile' },
          { id: 'help', icon: Headphones, label: 'Smart Queue Help', href: '/help', active: route.area === 'help' },
        ]} />
      </nav>}
      {startupError && <ErrorScreen
        variant="offline"
        title="Connection problem"
        message={startupError}
        actionLabel="Try again"
        onAction={() => {
          setStartupError('');
          setStartupAttempt(attempt => attempt + 1);
        }}
      />}
      {(ready || route.area === 'help') && <PageErrorBoundary><Page route={route} user={user} config={config} theme={theme} /></PageErrorBoundary>}
      {!ready && !startupError && route.area !== 'help' && <LoadingScreen label="Loading your page…" />}
    </main>
    <SiteFooter theme={theme} home={home} />
    <ToastViewport />
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const workers = navigator.serviceWorker;
  let controller = workers.controller;
  let reloadPending = false;
  function reloadUpdatedApp() {
    if (reloadPending && document.visibilityState === 'visible') {
      reloadPending = false;
      window.location.reload();
    }
  }
  workers.addEventListener('controllerchange', () => {
    if (controller && workers.controller && workers.controller !== controller) reloadPending = true;
    controller = workers.controller;
    reloadUpdatedApp();
  });
  window.addEventListener('load', async () => {
    try {
      const registration = await workers.register('/app-worker.js', { updateViaCache: 'none' });
      const checkForUpdate = () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return;
        if (reloadPending) return reloadUpdatedApp();
        registration.update().catch(() => {});
      };
      checkForUpdate();
      document.addEventListener('visibilitychange', checkForUpdate);
      window.addEventListener('pageshow', checkForUpdate);
      window.addEventListener('online', checkForUpdate);
      window.setInterval(checkForUpdate, 60_000);
    } catch (error) { console.error(error); }
  });
}
