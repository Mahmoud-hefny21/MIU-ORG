import { useState } from 'react';
import { Section } from './components.jsx';
import { formatMiuId } from './miu-id.js';

const labels = {
  pending: 'Pending', searching: 'Searching', found: 'Found', delivered: 'Delivered',
  not_found: 'Not found', cancelled: 'Cancelled',
};
const actionLabels = { searching: 'Claim request', found: 'Mark found', delivered: 'Mark delivered', not_found: 'Not found', cancelled: 'Cancel request' };

export default function FileRequests({ requests, submit }) {
  const [working, setWorking] = useState('');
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
          <p className="muted">{[request.room, formatMiuId(request.studentId), request.major, request.requirement].filter(Boolean).join(' · ')}</p>
          {actions.length > 0 && <div className="admissions-actions">{actions.map(status => <button className={'button ' + (status === 'searching' || status === 'delivered' || status === 'found' ? 'primary' : 'secondary')} key={status}
            type="button" disabled={Boolean(working)} onClick={async () => {
              setWorking(request.id);
              try { await submit('/operations/files/' + request.id, 'PUT', { status }); } finally { setWorking(''); }
            }}>
            {actionLabels[status]}
          </button>)}</div>}
        </article>;
      })}
    </div>
  </Section>;
}
