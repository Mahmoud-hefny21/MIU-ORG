import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api } from './api.js';
import { ErrorNote } from './components.jsx';
import { loadGoogle } from './integrations.js';

export function SignIn({ config, onLogin, theme }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const googleMount = useRef(null);
  const demo = config?.mode === 'demo';

  useEffect(() => {
    if (demo || !config?.googleClientId) return;
    let active = true;
    loadGoogle().then(google => {
      if (!active) return;
      google.initialize({
        client_id: config.googleClientId, hd: 'miuegypt.edu.eg',
        callback: async ({ credential }) => {
          if (!active) return;
          setError('');
          try { onLogin((await api('/session/google', 'POST', { credential })).user); }
          catch (error) { if (active) setError(error.message); }
        },
      });
      google.renderButton(googleMount.current, { theme: 'outline', size: 'large', text: 'signin_with' });
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [demo, config?.googleClientId, onLogin]);


  async function signIn(event) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { onLogin((await api('/session/password', 'POST', input)).user); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <section className="panel login-panel">
    <header className="login-heading">
      <img src={theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp'} alt="Misr International University" />
      <h1>Login</h1>
      <p>Use your applicant credentials or your MIU Google account.</p>
    </header>
    <ErrorNote message={error} />
      <form className="stack" onSubmit={signIn}>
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
    {config?.googleClientId && !demo && <div className="login-google"><span>or</span><div ref={googleMount} /></div>}
  </section>;
}
