import { Section } from './components.jsx';

const labels = {
  pending: 'Pending', searching: 'Searching', found: 'Found', delivered: 'Delivered',
  not_found: 'Not found', cancelled: 'Cancelled',
};

export default function FileRequests({ requests, submit }) {
  if (!requests.length) return null;
  return <Section title="File requests">
    <div className="admissions-cards">
      {requests.map(request => {
        const actions = !request.canManage ? [] : request.status === 'pending' ? ['searching', 'cancelled'] :
          !request.canProgress ? [] : request.status === 'searching' ? ['found', 'not_found', 'cancelled'] :
            request.status === 'found' ? ['delivered', 'not_found', 'cancelled'] : [];
        return <article key={request.id} className="panel admissions-card">
          <div className="admissions-card-head">
            <h3>{request.label} · {request.name}</h3>
            <span className="pill">{labels[request.status]}</span>
          </div>
          <p className="muted">{[request.room, request.studentId, request.major, request.requirement].filter(Boolean).join(' · ')}</p>
          {actions.length > 0 && <div className="admissions-actions">{actions.map(status => <button className={'button ' + (status === 'searching' || status === 'delivered' || status === 'found' ? 'primary' : 'secondary')} key={status}
            onClick={() => submit('/operations/files/' + request.id, 'PUT', { status })}>
            {status === 'searching' ? 'Claim request' : labels[status]}
          </button>)}</div>}
        </article>;
      })}
    </div>
  </Section>;
}
