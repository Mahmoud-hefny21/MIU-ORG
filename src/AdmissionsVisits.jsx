import { useState } from 'react';
import { reservationRequestId } from './api.js';
import { Section } from './components.jsx';
import VisitFields from './VisitFields.jsx';

const physical = services => services.filter(service => !['online', 'unavailable'].includes(service.mode));

export function TransferForm({ ticket, services, submit }) {
  const [serviceId, setServiceId] = useState(ticket.service);
  const [busy, setBusy] = useState(false);
  const options = physical(services);
  const service = options.find(item => item.id === serviceId);
  if (!service) return null;
  return <details>
    <summary>Transfer visit</summary>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      const input = { ...Object.fromEntries(new FormData(event.currentTarget)), revision: ticket.visitRevision };
      setBusy(true);
      await submit('/operations/transfers/' + ticket.id, 'POST', input);
      setBusy(false);
    }}>
      <label>Service<select name="service" value={serviceId} onChange={event => setServiceId(event.target.value)}>
        {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select></label>
      <label>Destination room<select name="room" key={serviceId} defaultValue={ticket.room} required>
        {service.rooms.map(room => <option key={room}>{room}</option>)}
      </select></label>
      <button className="button primary" disabled={busy}>Transfer</button>
    </form>
  </details>;
}

export function WalkIn({ services, submit }) {
  const options = physical(services);
  const [service, setService] = useState('');
  const [requestId, setRequestId] = useState(reservationRequestId);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
  return <Section title="Walk-in">
    <form className="panel admissions-card" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const { education, ...visit } = Object.fromEntries(new FormData(form));
      setBusy(true);
      const result = await submit('/operations/walk-ins', 'POST', { service, education, visit, requestId });
      setBusy(false);
      if (result) {
        setReceipt(result);
        setRequestId(reservationRequestId());
        setService('');
        form.reset();
      }
    }}>
      <div className="admissions-fields">
        <label>Service<select required value={service} onChange={event => setService(event.target.value)}>
          <option value="">Choose a service</option>
          {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {service === 'registrar' && <label>Educational system<select name="education" required>
          <option value="">Choose an educational system</option>
          {['American', 'British', 'IG', 'Egyptian Thanaweya Amma'].map(value => <option key={value}>{value}</option>)}
        </select></label>}
      </div>
      <VisitFields required />
      <div className="admissions-actions">
        <button className="button primary" disabled={busy}>Book and check in</button>
      </div>
      {receipt && <p role="status" className="pill">{receipt.label} · {receipt.name} · {receipt.room}</p>}
    </form>
  </Section>;
}
