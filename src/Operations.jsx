import { useState } from 'react';
import { api, date } from './api.js';
import { ErrorNote, useData } from './components.jsx';
import { Arrival } from './Ushers.jsx';
import Registrar from './Registrar.jsx';
import Queues from './Queues.jsx';

const titles = { arrivals: 'Arrival verification', handoff: 'Registrar handoffs', queues: 'Service queues' };

export default function Operations({ user, view, embedded = false }) {
  const { data, error, reload } = useData('/operations', 10000);
  const [notice, setNotice] = useState('');

  async function submit(path, method, body) {
    setNotice('');
    try { return await api(path, method, body); }
    catch (error) { setNotice(error.message); return null; }
    finally { reload(); }
  }

  return <section className={embedded ? 'admin-content' : 'workspace operator-layout'}>
    <h1>{titles[view]}</h1>
    {data && <p className="intro">{date(data.day)} · Egypt time</p>}
    <ErrorNote message={notice || error} />
    {view === 'arrivals' && <Arrival submit={submit} />}
    {view === 'handoff' && data && <Registrar handoffs={data.handoffs} canPrepare={user.role !== 'registrar'} submit={submit} />}
    {view === 'queues' && data && <Queues queues={data.queues} canConfigure={user.role === 'admin'} canCall={user.role === 'operator'} submit={submit} />}
  </section>;
}