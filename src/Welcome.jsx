import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Eye, EyeOff, Headphones } from 'lucide-react';
import { api } from './api.js';
import { ErrorNote } from './components.jsx';
import { loadGoogle } from './integrations.js';

export function SignIn({ config, onLogin, theme }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const googleMount = useRef(null);
  const submitting = useRef(false);

  const authenticate = useCallback(async (path, credentials) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const { user } = await api(path, 'POST', credentials);
      if (!user?.role) throw new Error('The server did not confirm sign-in. Try again.');
      onLogin(user);
    } catch (error) {
      setError(error.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }, [onLogin]);

  useEffect(() => {
    if (!config?.googleClientId) return;
    let active = true;
    const mount = googleMount.current;
    let observer;

    loadGoogle().then(google => {
      if (!active) return;
      google.initialize({
        client_id: config.googleClientId, hd: 'miuegypt.edu.eg',
        use_fedcm_for_button: true,
        callback: ({ credential }) => {
          if (active) authenticate('/session/google', { credential });
        },
      });
      let renderedWidth = 0;
      function renderButton() {
        const width = Math.min(400, mount.clientWidth);
        if (!active || width < 120 || width === renderedWidth) return;
        renderedWidth = width;
        mount.replaceChildren();
        google.renderButton(mount, {
          type: 'standard', theme: 'outline', size: 'large', shape: 'pill',
          text: 'signin_with', width: String(width), locale: 'en',
        });
      }
      observer = new ResizeObserver(renderButton);
      observer.observe(mount);
      renderButton();
    }).catch(error => { if (active) setError(error.message); });
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [config?.googleClientId, authenticate]);

  function signIn(event) {
    event.preventDefault();
    authenticate('/session/password', Object.fromEntries(new FormData(event.currentTarget)));
  }

  return <section className="panel login-panel">
    <header className="login-heading">
      <img src={theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp'} alt="Misr International University" />
      <h1>Login</h1>
      <p>{config?.googleClientId ? 'Use your applicant credentials or your MIU Google account.' : 'Use your applicant credentials.'}</p>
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
    <footer className="login-help-bar">
      <a className="login-help-link" href="/help">
        <Headphones size={19} className="login-help-icon" aria-hidden="true" />
        <span className="login-help-copy">
          <strong>Need Help?</strong>
          <small>Booking and ticket help</small>
        </span>
        <ChevronRight size={17} className="login-help-arrow" aria-hidden="true" />
      </a>
    </footer>
  </section>;
}
