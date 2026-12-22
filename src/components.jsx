import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardCheck, Clock3, CreditCard, Download, GraduationCap, Landmark, MapPin, Menu, RefreshCw, RotateCcw, SearchX, WifiOff, X } from 'lucide-react';
import { api, downloadExcel } from './api.js';
import { subscribeSavedToasts } from './toast.js';

export const serviceNames = { registrar: 'Registrar', finance: 'Tuition Payment', advising: 'Academic Advising', placement: 'Placement Test' };
export const serviceIcons = { registrar: Landmark, finance: CreditCard, advising: GraduationCap, placement: ClipboardCheck };

export function useData(path, refreshMs = 0) {
  const [state, setState] = useState({ path, data: null, error: '' });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || (refreshMs && document.visibilityState === 'hidden')) return;
      pending = true;
      try {
        const data = await api(path);
        if (active) setState({ path, data, error: '' });
      } catch (error) {
        if (active) setState(previous => ({
          path, data: previous.path === path && ![401, 403].includes(error.status) ? previous.data : null, error: error.message,
        }));
      } finally { pending = false; }
    }
    refresh();
    const interval = refreshMs ? setInterval(refresh, refreshMs) : null;
    if (refreshMs) {
      window.addEventListener('online', refresh);
      document.addEventListener('visibilitychange', refresh);
    }
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [path, refreshMs, version]);
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : '', reload: () => setVersion(value => value + 1) };
}

export function ErrorNote({ message }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}

export function ToastViewport() {
  const [toast, setToast] = useState(null);
  const [paused, setPaused] = useState(false);
  const [undoing, setUndoing] = useState(false);

  useEffect(() => subscribeSavedToasts(next => {
    setToast(next);
    setPaused(false);
    setUndoing(false);
  }), []);

  useEffect(() => {
    if (!toast || paused || undoing) return;
    const ms = toast.onUndo ? 6500 : 3800;
    const timer = setTimeout(() => setToast(current => (current?.id === toast.id ? null : current)), ms);
    return () => clearTimeout(timer);
  }, [toast, paused, undoing]);

  if (!toast) return null;

  function handleAction() {
    if (toast.onAction) {
      toast.onAction();
    } else if (toast.href) {
      window.location.assign(toast.href);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setToast(null);
  }

  async function handleUndo() {
    if (!toast.onUndo || undoing) return;
    setUndoing(true);
    try {
      await toast.onUndo();
    } finally {
      setUndoing(false);
      setToast(current => (current?.id === toast.id ? null : current));
    }
  }

  return (
    <div className="saved-toast-region" aria-live="polite" aria-atomic="true">
      <div
        className={toast.variant === 'error' ? 'saved-toast is-error' : 'saved-toast'}
        role="status"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <span className="saved-toast-icon" aria-hidden="true">
          {toast.variant === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
        </span>
        <strong className="saved-toast-title">{toast.title}</strong>
        {toast.onUndo && (
          <button type="button" className="saved-toast-undo" disabled={undoing} onClick={handleUndo}>
            <RotateCcw size={13} aria-hidden="true" /> {undoing ? 'Undoing…' : toast.undoLabel}
          </button>
        )}
        {!toast.onUndo && toast.actionLabel && (
          <button type="button" className="saved-toast-action" onClick={handleAction}>
            {toast.actionLabel}
          </button>
        )}
        <button type="button" className="saved-toast-close" aria-label="Dismiss notification" onClick={() => setToast(null)}>
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
export function Section({ title, children }) {
  return <section className="section"><h2>{title}</h2>{children}</section>;
}

export function useMenuDialog(open, setOpen) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previousFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusable = () => [...dialog.querySelectorAll('button:not(:disabled), a[href]')];
    focusable()[0]?.focus();
    const onKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      } else if (event.key === 'Tab') {
        const elements = focusable();
        const edge = event.shiftKey ? elements[0] : elements.at(-1);
        if (document.activeElement === edge || !dialog.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? elements.at(-1) : elements[0])?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open, setOpen]);
  return dialogRef;
}

export function MobileOverflowMenu({ items, title = 'Menu' }) {
  const [open, setOpen] = useState(false);
  const hasActive = items.some(item => item.active);
  const dialogRef = useMenuDialog(open, setOpen);

  if (!items.length) return null;

  return <>
    <button
      type="button"
      className="mobile-menu-trigger"
      aria-expanded={open}
      aria-current={hasActive && !open ? 'page' : undefined}
      onClick={() => setOpen(value => !value)}
    >
      <Menu size={18} aria-hidden="true" />
      <span>{title}</span>
    </button>
    {open && createPortal(
      <>
        <div className="mobile-menu-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
        <div className="mobile-menu-sheet" ref={dialogRef} role="dialog" aria-modal="true" aria-label={title}>
          <div className="mobile-menu-header">
            <strong>{title}</strong>
            <button type="button" className="mobile-menu-close" aria-label="Close menu" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <div className="mobile-menu-list">
            {items.map(item => {
              const Icon = item.icon;
              const className = item.active ? 'mobile-menu-row is-active' : 'mobile-menu-row';
              if (item.href) {
                return (
                  <a key={item.id} className={className} href={item.href} aria-current={item.active ? 'page' : undefined} onClick={() => setOpen(false)}>
                    <span className="mobile-menu-icon" aria-hidden="true"><Icon size={18} /></span>
                    <span>{item.label}</span>
                  </a>
                );
              }
              return (
                <button key={item.id} type="button" className={className} aria-current={item.active ? 'page' : undefined} onClick={() => { item.onSelect?.(); setOpen(false); }}>
                  <span className="mobile-menu-icon" aria-hidden="true"><Icon size={18} /></span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </>,
      document.body,
    )}
  </>;
}

// compact: a short title bar for inner work pages; overview pages keep the campus banner.
export function DashboardHeading({ title, icon: Icon, subtitle = '', children, level = 1, compact = false }) {
  if (level === 2) {
    return <header className="admissions-heading">
      {Icon && <span className="icon-box" aria-hidden="true"><Icon size={22} /></span>}
      <div><h2>{title}</h2>{subtitle && <p className="muted">{subtitle}</p>}{children}</div>
    </header>;
  }
  return (
    <header className={'panel service-hub-head' + (compact ? ' is-compact' : '')}>
      {!compact && <CampusPhoto caption={false} />}
      <div className="service-hub-body">
        <div className="service-hub-title">
          {Icon && <span className="icon-box" aria-hidden="true"><Icon size={22} /></span>}
          <div>
            <h1>{title}</h1>
            {subtitle && <p className="intro">{subtitle}</p>}
            {children}
          </div>
        </div>
        {!compact && <div className="hero-meta service-hub-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt time</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>}
      </div>
    </header>
  );
}
const localCampusImage = '/brand/miu-campus-wide.png';

export function BrandLogo({ theme, alt = '', fallback = 'MIU Smart Queue' }) {
  const src = theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp';
  const [failed, setFailed] = useState({});
  if (failed[src]) return fallback ? <strong className="brand-fallback">{fallback}</strong> : null;
  return <img src={src} alt={alt} onError={() => setFailed(current => ({ ...current, [src]: true }))} />;
}

export function CampusPhoto({ url, caption = true }) {
  const [failed, setFailed] = useState({});
  const src = url && !failed[url] ? url : localCampusImage;
  return <div className="campus-photo">
    {!failed[src] && <img src={src} alt="Misr International University campus"
      onError={() => setFailed(current => ({ ...current, [src]: true }))} />}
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

const errorIcons = {
  offline: WifiOff,
  not_found: SearchX,
  error: AlertTriangle,
};

export function ErrorScreen({
  eyebrow = 'MIU Smart Queue',
  title = 'Something went wrong',
  message = 'This page could not be displayed. Please try again.',
  variant = 'error',
  actionLabel,
  onAction,
  secondaryLabel,
  secondaryHref,
  compact = false,
}) {
  const BadgeIcon = errorIcons[variant] ?? AlertTriangle;
  return (
    <div className={compact ? 'error-screen is-compact' : 'error-screen'} role="alert">
      <div className="error-card">
        <div className="error-orbit" aria-hidden="true">
          <span className="error-ring" />
          <img className="loading-logo loading-logo-light" src="/brand/miu-logo-color.webp" alt="" />
          <img className="loading-logo loading-logo-dark" src="/brand/miu-logo-white.png" alt="" />
          <span className="error-badge"><BadgeIcon size={16} /></span>
        </div>
        <div className="error-copy">
          <span className="error-eyebrow">{eyebrow}</span>
          <h2 className="error-title">{title}</h2>
          {message && <p className="error-message">{message}</p>}
        </div>
        {(onAction || secondaryHref) && (
          <div className="error-actions">
            {onAction && (
              <button type="button" className="button primary" onClick={onAction}>
                <RefreshCw size={16} aria-hidden="true" /> {actionLabel || 'Try again'}
              </button>
            )}
            {secondaryHref && (
              <a className={onAction ? 'button secondary' : 'button primary'} href={secondaryHref}>
                {secondaryLabel || 'Go home'}
              </a>
            )}
          </div>
        )}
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

  const today = shiftCairoDate(0);
  const activePreset = !from && !to
    ? 'all'
    : from === today && to === today
      ? 'today'
      : from === shiftCairoDate(6) && to === today
        ? '7d'
        : from === shiftCairoDate(29) && to === today
          ? '30d'
          : '';

  return (
    <form className="panel report-export-card" onSubmit={handleDownload}>
      <div className="report-export-head">
        <div>
          <h3>{title}</h3>
          <p className="muted">{subtitle}</p>
        </div>
        <div className="report-presets" role="group" aria-label="Quick date ranges">
          <button type="button" className="report-preset" aria-pressed={activePreset === 'today'} onClick={() => { setFrom(today); setTo(today); setError(''); }}>Today</button>
          <button type="button" className="report-preset" aria-pressed={activePreset === '7d'} onClick={() => { setFrom(shiftCairoDate(6)); setTo(today); setError(''); }}>Last 7 days</button>
          <button type="button" className="report-preset" aria-pressed={activePreset === '30d'} onClick={() => { setFrom(shiftCairoDate(29)); setTo(today); setError(''); }}>Last 30 days</button>
          <button type="button" className="report-preset" aria-pressed={activePreset === 'all'} onClick={() => { setFrom(''); setTo(''); setError(''); }}>All past</button>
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
