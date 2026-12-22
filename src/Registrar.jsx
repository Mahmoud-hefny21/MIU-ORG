import { Section } from './components.jsx';
import { ProgressButton } from './Queues.jsx';
import './registrar.css';
import VisitFields from './VisitFields.jsx';
import { TransferForm } from './AdmissionsVisits.jsx';
import { facultyCode, formatMiuId } from './miu-id.js';

const fileStatus = { pending: 'File requested', searching: 'File: searching', found: 'File found', delivered: 'File delivered', not_found: 'File not found' };
const openFile = ['pending', 'searching', 'found'];

export default function Registrar({ handoffs, fileRequests = [], services = [], canEdit = false, submit }) {
  const ready = (item, secondary) => <ProgressButton path={'/operations/handoff/' + item.id} body={{ status: 'ready' }} submit={submit}
    secondary={secondary}>{item.service === 'registrar' ? 'Mark ready for Registrar' : 'Mark ready for staff'}</ProgressButton>;
  const latestFile = new Map(fileRequests.filter(request => request.status !== 'cancelled')
    .sort((a, b) => a.requestedAt - b.requestedAt).map(request => [request.ticketId, request]));
  return <Section title={handoffs.some(item => item.service !== 'registrar') ? 'Room handoffs' : 'Registrar handoffs'}>
        {!handoffs.length && <p className="panel">No arrivals to prepare yet.</p>}
        <div className="stack">{[...handoffs].sort((a, b) => (a.handoff === 'ready') - (b.handoff === 'ready')).map(item => <article className="panel stack registrar-handoff" key={item.id}>
          <div className="admin-booking-top">
            <div className="admin-booking-title">
              <span className="admin-booking-code">{item.label}</span>
              <strong>{item.name}</strong>
            </div>
            <span className={item.handoff === 'ready' ? 'pill live-pill' : 'pill'}>
              {{ received: 'Received', preparing: 'Preparing file', ready: item.service === 'registrar' ? 'Ready for Registrar' : 'Ready for staff' }[item.handoff]}
            </span>
          </div>
          <p>{[item.room, item.education].filter(Boolean).join(' · ')}</p>
          <p>{[item.visit?.studentId && 'MIU ID: ' + formatMiuId(item.visit.studentId), item.visit?.faculty && facultyCode(item.visit.faculty), item.visit?.major, item.visit?.purpose,
            item.serviceCode && 'Service: ' + item.serviceCode, item.fileRequirement].filter(Boolean).join(' · ')}</p>
          {item.note && <p>{item.note}</p>}
          {latestFile.has(item.id) && <p><span className={latestFile.get(item.id).status === 'delivered' ? 'pill live-pill' :
            latestFile.get(item.id).status === 'not_found' ? 'pill is-warn' : 'pill'}>{fileStatus[latestFile.get(item.id).status]}</span></p>}
          {/* One button for the next step; the rest waits under More. */}
          {item.canPrepare && item.handoff !== 'ready' && <>
            <div className="admissions-actions">
              {item.handoff === 'received'
                ? <ProgressButton path={'/operations/handoff/' + item.id} body={{ status: 'preparing' }} submit={submit}>Start preparation</ProgressButton>
                : ready(item, false)}
            </div>
            {(item.handoff === 'received' || !openFile.includes(latestFile.get(item.id)?.status)) && <details>
              <summary>More</summary>
              <div className="admissions-actions">
                {item.handoff === 'received' && ready(item, true)}
                {!openFile.includes(latestFile.get(item.id)?.status) && <ProgressButton path={'/operations/handoff/' + item.id + '/file'}
                  body={{}} submit={submit} secondary>Request file</ProgressButton>}
              </div>
            </details>}
          </>}
          {canEdit && ['booked', 'checked_in'].includes(item.status) && <details>
            <summary>Edit visit</summary>
            <form className="stack" key={item.visitRevision} onSubmit={event => {
              event.preventDefault();
              submit('/operations/handoff/' + item.id + '/details', 'PUT', { ...Object.fromEntries(new FormData(event.currentTarget)), revision: item.visitRevision });
            }}>
              <VisitFields visit={item.visit} />
              <button className="button">Save visit</button>
            </form>
          </details>}
          {item.canTransfer && ['checked_in', 'skipped'].includes(item.status) &&
            <TransferForm key={item.service + ':' + item.room} ticket={item} services={services} submit={submit} />}
        </article>)}</div>
      </Section>;
}
