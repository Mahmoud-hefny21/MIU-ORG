import { useState } from 'react';
import { Activity, CheckCircle2, ClipboardCheck, Clock3, FileText, LayoutList, ScanLine, Users } from 'lucide-react';
import { api, date } from './api.js';
import { DashboardHeading, ErrorNote, LoadingScreen, ReportExport, useData } from './components.jsx';
import { Arrival } from './Ushers.jsx';
import Registrar from './Registrar.jsx';
import Queues, { waitingCount } from './Queues.jsx';
import ServeQueue from './ServeQueue.jsx';
import FileRequests from './AdmissionsFileRequests.jsx';
import { WalkIn } from './AdmissionsVisits.jsx';
import RescheduleReservation from './RescheduleReservation.jsx';
import { roleLabels } from './role-labels.js';
import './admissions.css';

const titles = { arrivals: 'Arrival Verification', handoff: 'Room Handoffs', queues: 'Service Queues', admissions: 'Live Operations' };
const subtitles = {
  arrivals: 'Scan visitor MIU passes, confirm arrivals, and register campus walk-ins.',
  handoff: 'Prepare visitor files, confirm room readiness, and manage room transfers.',
  queues: 'Manage live queues, on-duty shifts, and call the next ticket.',
  admissions: 'Coordinate arrivals, walk-ins, room handoffs, and file requests.',
};
const viewIcons = { arrivals: ScanLine, handoff: ClipboardCheck, queues: LayoutList, admissions: Activity };
const roomViews = new Map([['007', 'Room 007'], ['oob', 'Room OOB']]);
const serviceViews = new Map([['registrar', 'Registrar'], ['advising', 'Academic Advising'], ['finance', 'Tuition Payment']]);
const exportScopeNames = {
  registrar: 'Registrar',
  advising_staff: 'Academic Advising',
  finance_staff: 'Tuition Payment',
};

export default function Operations({ user, view, embedded = false, initialTool = null }) {
  const { data, error, reload } = useData('/operations', view === 'queues' && user.role !== 'admin' ? 4000 : 10000);
  const [notice, setNotice] = useState('');
  const [selectedTool, setSelectedTool] = useState(initialTool);
  const canConfigure = ['admin', 'admissions_office'].includes(user.role);
  const pendingHandoffs = (data?.handoffs ?? []).filter(item => item.handoff !== 'ready').length;
  const openFiles = (data?.fileRequests ?? []).filter(r => !['delivered', 'cancelled', 'not_found'].includes(r.status)).length;
  const withCount = (label, count) => count ? `${label} (${count})` : label;
  const toolsFirst = view === 'admissions' && !canConfigure;
  // Ushers and leaders only see a tab when it has work in it.
  const showHandoffs = !toolsFirst || !(data?.canCheckIn || data?.canWalkIn) || data?.handoffs?.length > 0;
  const showFiles = toolsFirst || view === 'arrivals' ? data?.fileRequests?.length > 0 : true;
  // An usher who scans gets walk-in right under the scanner, not as a separate tab.
  const walkInUnderScan = toolsFirst && data?.canCheckIn && data?.canWalkIn;
  const tools = [
    ...(data?.canCheckIn ? [['check-in', 'Check-in']] : []),
    ...(data?.canWalkIn && !walkInUnderScan ? [['walk-in', 'Walk-in']] : []),
    ...(showHandoffs ? [['handoffs', withCount('Handoffs', pendingHandoffs)]] : []),
    ...(showFiles ? [['files', withCount('File requests', openFiles)]] : []),
    ...(view === 'admissions' && data?.queues.length ? [['queues', 'Queues']] : []),
  ];
  const defaultTool = view === 'admissions' && canConfigure && data?.queues.length ? 'queues' : tools[0][0];
  const tool = tools.some(([id]) => id === selectedTool) ? selectedTool : defaultTool;
  const Icon = viewIcons[view];
  const params = new URLSearchParams(window.location.search);
  const room = user.role === 'admin' && view === 'handoff' ? roomViews.get(params.get('room')) : null;
  const service = user.role === 'admin' && view === 'queues' && serviceViews.has(params.get('service')) ? params.get('service') : null;
  const title = room ? room + ' handoffs' : service ? serviceViews.get(service) + ' queue' :
    view === 'queues' && !embedded ? roleLabels[user.role] + ' Dashboard' : titles[view];

  async function submit(path, method, body, { onError } = {}) {
    setNotice('');
    try { return await api(path, method, body); }
    catch (error) {
      if (!onError?.(error)) setNotice(error.message);
      return null;
    }
    finally { reload(); }
  }

  const visibleQueues = (view === 'queues' && service)
    ? (data?.queues ?? []).filter(q => q.key === service)
    : (data?.queues ?? []);
  const totalWaiting = visibleQueues.reduce((sum, q) => sum + waitingCount(q), 0);
  const totalServing = visibleQueues.filter(q => Boolean(q.nowServing)).length;
  const totalStaffWorking = visibleQueues.reduce((sum, q) => sum + (q.staffWorking || 0), 0);
  const totalCompleted = visibleQueues.reduce((sum, q) => sum + (q.completed || 0), 0);
  const primaryServing = visibleQueues.find(q => q.nowServing)?.nowServing || '—';
  const totalHandoffs = data?.handoffs?.length ?? 0;
  const readyHandoffs = totalHandoffs - pendingHandoffs;

  const kpis = view === 'queues' ? [
    { label: 'Now Serving', value: primaryServing, Icon: Activity, tone: 'is-blush' },
    { label: 'Waiting in Queue', value: totalWaiting, Icon: Clock3, tone: '' },
    { label: 'Staff on Duty', value: totalStaffWorking, Icon: Users, tone: 'is-ok' },
    { label: 'Completed Today', value: totalCompleted, Icon: CheckCircle2, tone: '' },
  ] : view === 'handoff' ? [
    { label: 'Total Handoffs', value: totalHandoffs, Icon: ClipboardCheck, tone: 'is-blush' },
    { label: 'Preparing / Received', value: pendingHandoffs, Icon: Clock3, tone: '' },
    { label: 'Ready for Room', value: readyHandoffs, Icon: CheckCircle2, tone: 'is-ok' },
    { label: 'Open File Requests', value: openFiles, Icon: FileText, tone: '' },
  ] : [
    { label: 'Active Handoffs', value: totalHandoffs, Icon: ClipboardCheck, tone: 'is-blush' },
    { label: 'Waiting in Queue', value: totalWaiting, Icon: Clock3, tone: '' },
    { label: 'Queues Serving', value: totalServing, Icon: Activity, tone: 'is-ok' },
    { label: 'Open File Requests', value: openFiles, Icon: FileText, tone: '' },
  ];

  const summary = data && canConfigure && (
    <dl className="leader-kpi-grid" aria-label="Live operations summary">
      {kpis.map(({ label, value, Icon: KpiIcon, tone }) => (
        <div className={`panel leader-kpi-card ${tone}`} key={label}>
          <span className="leader-kpi-icon" aria-hidden="true"><KpiIcon size={20} /></span>
          <div><dd>{value}</dd><dt>{label}</dt></div>
        </div>
      ))}
    </dl>
  );
  const reschedule = data?.canReschedule && <RescheduleReservation submit={submit} />;

  return <section className={embedded ? 'admin-content' : 'workspace operator-layout service-detail-page'}>
    {(!embedded || view !== 'admissions') && (
      <DashboardHeading title={title} subtitle={canConfigure ? subtitles[view] : ''} icon={Icon} level={1} compact>
        {data && <p className="muted">{date(data.day)} · Egypt time</p>}
      </DashboardHeading>
    )}
    {/* On an usher's Today page the day card above already says when the connection drops. */}
    <ErrorNote message={notice || (embedded && toolsFirst ? '' : error)} />
    {!data && !error && <LoadingScreen compact label="Loading operations…" />}
    {summary}
    {user.role === 'registrar' && <nav className="staff-workspace-nav" aria-label="Registrar workspace">
      <a href="/staff/queues" aria-current={view === 'queues' ? 'page' : undefined}><LayoutList size={18} aria-hidden="true" /><span>Queue</span></a>
      <a href="/staff/handoff" aria-current={view === 'handoff' ? 'page' : undefined}><ClipboardCheck size={18} aria-hidden="true" /><span>Handoffs</span></a>
    </nav>}
    {['arrivals', 'admissions'].includes(view) && data && <>
      {tools.length > 1 && <nav className="admissions-navigation" aria-label="Operations tools">
        {tools.map(([id, label]) => <button key={id} type="button" className={'button ' + (tool === id ? 'primary' : 'secondary')}
          aria-current={tool === id ? 'page' : undefined} onClick={() => setSelectedTool(id)}>{label}</button>)}
      </nav>}
      {tool === 'check-in' && <Arrival submit={submit} services={data.services} />}
      {tool === 'check-in' && walkInUnderScan && <details className="panel stack"><summary>Register walk-in</summary><WalkIn services={data.services} submit={submit} /></details>}
      {tool === 'walk-in' && <WalkIn services={data.services} submit={submit} />}
      {tool === 'handoffs' && <Registrar handoffs={data.handoffs} fileRequests={data.fileRequests} services={data.services} canEdit={data.canEditVisits} submit={submit} />}
      {tool === 'files' && (data.fileRequests?.length
        ? <FileRequests requests={data.fileRequests} submit={submit} />
        : <p className="panel muted">No file requests.</p>)}
      {tool === 'queues' && <Queues queues={data.queues} canConfigure={canConfigure} canCall={false} submit={submit} />}
    </>}
    {view === 'handoff' && data && <>
      {data.canWalkIn && <details className="panel stack"><summary>Register walk-in</summary><WalkIn services={data.services} submit={submit} /></details>}
      <Registrar handoffs={room ? data.handoffs.filter(item => item.room === room) : data.handoffs}
        fileRequests={data.fileRequests} services={data.services} canEdit={data.canEditVisits} submit={submit} />
      <FileRequests requests={(data.fileRequests ?? []).filter(item => !room || item.room === room)} submit={submit} />
    </>}
    {view === 'queues' && data && (user.role === 'admin'
      ? <Queues queues={service ? data.queues.filter(item => item.key === service) : data.queues} canConfigure canCall={false} submit={submit} />
      : <ServeQueue queues={data.queues} services={data.services} submit={submit} live={!error} />)}
    {reschedule}
    {!embedded && exportScopeNames[user.role] && (
      <details className="panel stack">
        <summary>Excel report</summary>
        <ReportExport
          endpoint="/operations/reservations.xlsx"
          title={`Download ${exportScopeNames[user.role]} Excel`}
          subtitle={`Includes only ${exportScopeNames[user.role]} records for your selected date period.`}
        />
      </details>
    )}
  </section>;
}
