import { Section } from './components.jsx';
import { ProgressButton } from './Queues.jsx';
import './registrar.css';
import VisitFields from './VisitFields.jsx';
import { TransferForm } from './AdmissionsVisits.jsx';

export default function Registrar({ handoffs, services = [], canEdit = false, submit }) {
  return <Section title={handoffs.some(item => item.service !== 'registrar') ? 'Room handoffs' : 'Registrar handoffs'}>
        {!handoffs.length && <p className="panel">No arrivals to prepare yet.</p>}
        <div className="stack">{handoffs.map(item => <article className="panel stack registrar-handoff" key={item.id}>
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
          <p>{[item.visit?.studentId && 'MIU ID: ' + item.visit.studentId, item.visit?.major, item.visit?.purpose,
            item.serviceCode && 'Service: ' + item.serviceCode, item.fileRequirement].filter(Boolean).join(' · ')}</p>
          {item.note && <p>{item.note}</p>}
          {item.canPrepare && item.handoff !== 'ready' && (
            <div className="admissions-actions">
              <ProgressButton path={'/operations/handoff/' + item.id}
                body={{ status: 'ready' }} submit={submit}>{item.service === 'registrar' ? 'Mark ready for Registrar' : 'Mark ready for staff'}</ProgressButton>
              {item.handoff === 'received' && <ProgressButton path={'/operations/handoff/' + item.id}
                body={{ status: 'preparing' }} submit={submit} secondary>Start preparation</ProgressButton>}
              <ProgressButton path={'/operations/handoff/' + item.id + '/file'}
                body={{}} submit={submit} secondary>Request file</ProgressButton>
            </div>
          )}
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
