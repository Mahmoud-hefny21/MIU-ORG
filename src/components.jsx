import { useEffect, useState } from 'react';
import { Activity, CalendarDays, Clock3, CreditCard, GraduationCap, Landmark, Users } from 'lucide-react';
import { api } from './api.js';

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
const localCampusImage = '/brand/miu-campus.jpg';

export function CampusPhoto({ url, caption = true }) {
  const [failedUrl, setFailedUrl] = useState(null);
  return <div className="campus-photo">
    <img src={url && url !== failedUrl ? url : localCampusImage} alt="Misr International University campus"
      onError={url && url !== failedUrl ? () => setFailedUrl(url) : undefined} />
    {caption && <span><Landmark size={16} /> Misr International University</span>}
  </div>;
}
export function Hours({ children }) {
  return <p className="hours"><CalendarDays size={17} />{children}</p>;
}
