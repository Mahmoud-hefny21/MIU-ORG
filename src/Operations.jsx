import { useState } from 'react';
import { api, date } from './api.js';
import { ErrorNote, ReportExport, useData } from './components.jsx';
import { Arrival } from './Ushers.jsx';
import Registrar from './Registrar.jsx';
import Queues from './Queues.jsx';

const titles = { arrivals: 'Arrival verification', handoff: 'Registrar handoffs', queues: 'Service queues' };
const exportScopeNames = {
  outside: 'Arrival Verification',
  inside_007: 'Registrar · Room 007',
  inside_oob: 'Registrar · Room OOB',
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

  return <section className={embedded ? 'admin-content' : 'workspace operator-layout'}>
    <h1>{titles[view]}</h1>
    {data && <p className="intro">{date(data.day)} · Egypt time</p>}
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
