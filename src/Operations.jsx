import { useState } from 'react';
import { ClipboardCheck, Clock3, LayoutList, MapPin, ScanLine } from 'lucide-react';
import { api, date } from './api.js';
import { CampusPhoto, ErrorNote, ReportExport, useData } from './components.jsx';
import { Arrival } from './Ushers.jsx';
import Registrar from './Registrar.jsx';
import Queues from './Queues.jsx';

const titles = { arrivals: 'Arrival verification', handoff: 'Registrar handoffs', queues: 'Service queues' };
const viewIcons = { arrivals: ScanLine, handoff: ClipboardCheck, queues: LayoutList };
const exportScopeNames = {
  registrar: 'Registrar',
  advising_staff: 'Academic Advising',
  finance_staff: 'Tuition Payment',
};

export default function Operations({ user, view, embedded = false }) {
  const { data, error, reload } = useData('/operations', 10000);
  const [notice, setNotice] = useState('');

  async function submit(path, method, body, { onError } = {}) {
    setNotice('');
    try { return await api(path, method, body); }
    catch (error) {
      if (!onError?.(error)) setNotice(error.message);
      return null;
    }
    finally { reload(); }
  }

  return <section className={embedded ? 'admin-content' : 'workspace operator-layout service-detail-page'}>
    {embedded ? <>
      <h1>{titles[view]}</h1>
      {data && <p className="intro">{date(data.day)} · Egypt time</p>}
    </> : (
      <header className="panel service-hub-head">
        <CampusPhoto caption={false} />
        <div className="service-hub-body">
          <div className="service-hub-title">
            {(() => { const Icon = viewIcons[view]; return Icon ? <span className="icon-box"><Icon size={22} /></span> : null; })()}
            <div>
              <h1>{titles[view]}</h1>
              {data && <p className="intro">{exportScopeNames[user.role] || 'MIU Staff Workspace'}</p>}
            </div>
          </div>
          {data && (
            <div className="hero-meta service-hub-meta">
              <span className="hero-meta-item"><Clock3 size={14} /> {date(data.day)} · Egypt time</span>
              <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
            </div>
          )}
        </div>
      </header>
    )}
    <ErrorNote message={notice || error} />
    {view === 'arrivals' && <Arrival submit={submit} />}
    {view === 'handoff' && data && <Registrar handoffs={data.handoffs} canPrepare={user.role !== 'registrar'} submit={submit} />}
    {user.role === 'registrar' && <nav className="staff-workspace-nav" aria-label="Registrar workspace">
      <a href="/staff/queues" aria-current={view === 'queues' ? 'page' : undefined}>Registrar queue</a>
      <a href="/staff/handoff" aria-current={view === 'handoff' ? 'page' : undefined}>Handoffs</a>
    </nav>}
    {view === 'queues' && data && <Queues queues={data.queues} canConfigure={user.role === 'admin'} canCall={user.role !== 'admin'} submit={submit} />}
    {!embedded && exportScopeNames[user.role] && (
      <div className="section">
        <h2>Excel report</h2>
        <ReportExport
          endpoint="/operations/reservations.xlsx"
          title={`Download ${exportScopeNames[user.role]} Excel`}
          subtitle={`Includes only ${exportScopeNames[user.role]} records for your selected date period.`}
        />
      </div>
    )}
  </section>;
}
