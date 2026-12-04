import { useEffect, useState } from 'react';
import { Activity, CalendarDays, Clock3, CreditCard, Download, GraduationCap, Landmark, Users } from 'lucide-react';
import { api, downloadExcel } from './api.js';

export const serviceNames = { registrar: 'Registrar', finance: 'Tuition Payment', advising: 'Academic Advising' };
export const serviceIcons = { registrar: Landmark, finance: CreditCard, advising: GraduationCap };

export function useData(path, refreshMs = 0) {
  const [state, setState] = useState({ path, data: null, error: '' });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const data = await api(path);
        if (active) setState({ path, data, error: '' });
      } catch (error) {
        if (active) setState(previous => ({ path, data: previous.path === path ? previous.data : null, error: error.message }));
      } finally { pending = false; }
    }
    refresh();
    const interval = refreshMs ? setInterval(refresh, refreshMs) : null;
    return () => { active = false; clearInterval(interval); };
  }, [path, refreshMs, version]);
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : '', reload: () => setVersion(value => value + 1) };
}

export function ErrorNote({ message }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}
export function Section({ title, children }) {
  return <section className="section"><h2>{title}</h2>{children}</section>;
}
export function Metrics({ status }) {
  return <div className="metrics">
    <div><Users /><span>People ahead</span><strong>{status.peopleAhead}</strong></div>
    <div><Clock3 /><span>Estimated wait</span><strong>{status.estimatedMinutes} min</strong></div>
    <div><Activity /><span>Now serving</span><strong>{status.nowServing || '—'}</strong></div>
  </div>;
}
const localCampusImage = '/brand/miu-campus-wide.png';

export function CampusPhoto({ url, caption = true }) {
  const [failedUrl, setFailedUrl] = useState(null);
  return <div className="campus-photo">
    <img src={url && url !== failedUrl ? url : localCampusImage} alt="Misr International University campus"
      onError={url && url !== failedUrl ? () => setFailedUrl(url) : undefined} />
    {caption && <span><Landmark size={16} /> Misr International University</span>}
  </div>;
}
export function LoadingScreen({ title = 'MIU Smart Queue', label = 'Loading your page…', compact = false }) {
  return (
    <div className={compact ? 'loading-screen is-compact' : 'loading-screen'} role="status" aria-live="polite">
      <div className="loading-card">
        <div className="loading-orbit" aria-hidden="true">
          <span className="loading-ring" />
          <img className="loading-logo loading-logo-light" src="/brand/miu-logo-color.webp" alt="" />
          <img className="loading-logo loading-logo-dark" src="/brand/miu-logo-white.png" alt="" />
        </div>
        <div className="loading-copy">
          <strong className="loading-title">{title}</strong>
          <p className="loading-label">{label}</p>
        </div>
      </div>
    </div>
  );
}

export function Hours({ children }) {
  return <p className="hours"><CalendarDays size={17} />{children}</p>;
}

function shiftCairoDate(daysBack) {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() - daysBack);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(now);
}

export function ReportExport({ endpoint, title = 'Export Excel report', subtitle = 'Choose a date range or leave blank for all past reservations.' }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  async function handleDownload(event) {
    event.preventDefault();
    if (from && to && from > to) {
      setError('Start date must be on or before end date.');
      return;
    }
    setExporting(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const query = params.toString();
      await downloadExcel(query ? `${endpoint}?${query}` : endpoint);
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <form className="panel report-export-card" onSubmit={handleDownload}>
      <div className="report-export-head">
        <div>
          <h3>{title}</h3>
          <p className="muted">{subtitle}</p>
        </div>
        <div className="report-presets" role="group" aria-label="Quick date ranges">
          <button type="button" className="report-preset" onClick={() => { const t = shiftCairoDate(0); setFrom(t); setTo(t); setError(''); }}>Today</button>
          <button type="button" className="report-preset" onClick={() => { setFrom(shiftCairoDate(6)); setTo(shiftCairoDate(0)); setError(''); }}>Last 7 days</button>
          <button type="button" className="report-preset" onClick={() => { setFrom(shiftCairoDate(29)); setTo(shiftCairoDate(0)); setError(''); }}>Last 30 days</button>
          <button type="button" className="report-preset" onClick={() => { setFrom(''); setTo(''); setError(''); }}>All past</button>
        </div>
      </div>
      <div className="report-export-controls">
        <label>From date
          <input type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setError(''); }} disabled={exporting} />
        </label>
        <label>To date
          <input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setError(''); }} disabled={exporting} />
        </label>
        <button className="button primary report-export-btn" type="submit" disabled={exporting}>
          <Download size={17} aria-hidden="true" /> {exporting ? 'Preparing Excel…' : 'Download Excel report'}
        </button>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}
