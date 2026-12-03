import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api } from './api.js';
import { ErrorNote } from './components.jsx';
import { loadGoogle } from './integrations.js';

export function SignIn({ config, onLogin, theme }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [googleLayoutReport, setGoogleLayoutReport] = useState('');
  const googleMount = useRef(null);
  const diagnoseGoogleLayout = new URLSearchParams(window.location.search).has('google-layout');

  useEffect(() => {
    if (!config?.googleClientId) return;
    let active = true;
    let buttonObserver;
    let paintFrame;
    loadGoogle().then(google => {
      if (!active) return;
      const mount = googleMount.current;
      google.initialize({
        client_id: config.googleClientId, hd: 'miuegypt.edu.eg',
        callback: async ({ credential }) => {
          if (!active) return;
          setError('');
          try { onLogin((await api('/session/google', 'POST', { credential })).user); }
          catch (error) { if (active) setError(error.message); }
        },
      });
      delete mount.dataset.ready;
      mount.replaceChildren();
      buttonObserver = new MutationObserver(() => {
        const frame = mount.querySelector('iframe');
        if (!frame) return;
        buttonObserver.disconnect();
        frame.addEventListener('load', () => {
          if (!active || !mount.contains(frame)) return;
          paintFrame = requestAnimationFrame(() => {
            paintFrame = requestAnimationFrame(() => { mount.dataset.ready = 'true'; });
          });
        }, { once: true });
      });
      buttonObserver.observe(mount, { childList: true, subtree: true });
      google.renderButton(mount, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: '290', locale: 'en' });
    }).catch(error => { if (active) setError(error.message); });
    return () => {
      active = false;
      buttonObserver?.disconnect();
      cancelAnimationFrame(paintFrame);
    };
  }, [config?.googleClientId, onLogin]);


  async function signIn(event) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { onLogin((await api('/session/password', 'POST', input)).user); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  function inspectGoogleLayout() {
    const mount = googleMount.current;
    const frame = mount?.querySelector('iframe');
    const rect = frame?.getBoundingClientRect();
    const slot = mount?.getBoundingClientRect();
    const style = frame && getComputedStyle(frame);
    setGoogleLayoutReport([
      'Login layout check',
      'Viewport: ' + innerWidth + ' px, DPR: ' + devicePixelRatio + ', scale: ' + (window.visualViewport?.scale ?? 1),
      'Slot: ' + (slot ? Math.round(slot.width) + ' × ' + Math.round(slot.height) : 'unavailable'),
      'Frame: ' + (rect ? Math.round(rect.width) + ' × ' + Math.round(rect.height) : 'unavailable'),
      'Frame offset: ' + (rect && slot ? Math.round(rect.x - slot.x) + ' px' : 'unavailable'),
      'Frame CSS: ' + (style ? style.width + ', zoom ' + style.zoom + ', transform ' + style.transform : 'unavailable'),
      matchMedia('(display-mode: standalone)').matches ? 'Installed app' : 'Browser tab',
    ].join('\n'));
  }

  return <section className="panel login-panel">
    <header className="login-heading">
      <img src={theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp'} alt="Misr International University" />
      <h1>Login</h1>
      <p>Use your applicant credentials or your MIU Google account.</p>
    </header>
    <ErrorNote message={error} />
      <form className="stack login-form" onSubmit={signIn}>
        <label>Username<input name="username" autoComplete="username" maxLength={190} required /></label>
        <div className="login-password-field">
          <label htmlFor="login-password">Password</label>
          <div className="login-password">
            <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" maxLength={200} required />
            <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
        </div>
        <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Login'}</button>
      </form>
    {config?.googleClientId && <div className="login-google"><span className="login-divider">OR</span><div className="login-google-button" ref={googleMount} /></div>}
    {diagnoseGoogleLayout && <>
      <button type="button" className="text-button" onClick={inspectGoogleLayout}>Check Google button size</button>
      {googleLayoutReport && <output className="login-layout-report">{googleLayoutReport}</output>}
    </>}
  </section>;
}
