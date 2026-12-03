import { Section } from './components.jsx';
import { ProgressButton } from './Queues.jsx';
import './registrar.css';

export default function Registrar({ handoffs, canPrepare, submit }) {
  return <Section title="Registrar handoffs">
        {!handoffs.length && <p className="panel">No arrivals to prepare yet.</p>}
        <div className="stack">{handoffs.map(item => <article className="panel stack registrar-handoff" key={item.id}>
          <h3>{item.label} · {item.name}</h3><p>{item.room} · {item.education}</p>
          {item.note && <p>{item.note}</p>}
          <span className="pill">{{ received: 'Received', preparing: 'Preparing file', ready: 'Ready for Registrar' }[item.handoff]}</span>
          {canPrepare && item.handoff !== 'ready' && <ProgressButton path={'/operations/handoff/' + item.id}
            body={{ status: item.handoff === 'received' ? 'preparing' : 'ready' }} submit={submit}>
            {item.handoff === 'received' ? 'Start preparation' : 'Mark ready for Registrar'}
          </ProgressButton>}
        </article>)}</div>
      </Section>;
}
