import { ArrowLeft, Building2, Clock3, Headphones, Mail, MapPin, Phone, QrCode } from 'lucide-react';
import { CampusPhoto } from './components.jsx';

const steps = [
  { n: '1', title: 'Sign in', text: 'Applicants use their applicant username & password; current students use their @miuegypt.edu.eg Google account.' },
  { n: '2', title: 'Book a window', text: 'Pick an eligible service, confirm your educational system (for Registrar), and reserve an available arrival window.' },
  { n: '3', title: 'Scan on arrival', text: 'Open My tickets and show your QR code (or manual code) to the outside usher to join the live queue.' },
];

export default function Help({ home }) {
  return <div className="workspace help-page">
    <a className="text-button back" href={home}><ArrowLeft size={17} /> Back</a>

    <header className="panel service-hub-head">
      <CampusPhoto caption={false} />
      <div className="service-hub-body">
        <div className="service-hub-title">
          <span className="icon-box"><Headphones size={22} /></span>
          <div>
            <h1>Smart Queue Help</h1>
            <p className="intro">Everything you need to book an arrival window, track your queue, and check in smoothly on campus.</p>
          </div>
        </div>
        <div className="hero-meta service-hub-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt time</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
      </div>
    </header>

    <section className="section" aria-label="How it works">
      <h2>How it works</h2>
      <div className="help-steps">
        {steps.map(step => (
          <article className="panel help-step" key={step.n}>
            <span className="help-step-num">{step.n}</span>
            <h3>{step.title}</h3>
            <p className="muted">{step.text}</p>
          </article>
        ))}
      </div>
    </section>

    <div className="help-grid">
      <section className="panel help-info-card">
        <h2><Building2 size={18} /> Services &amp; Room Routing</h2>
        <ul className="help-list">
          <li><strong>Registrar (Applicants):</strong> American, British &amp; IG → <strong>Room 007</strong> · Egyptian Thanaweya Amma → <strong>Room OOB</strong>.</li>
          <li><strong>Tuition Payment (Applicants):</strong> Finance Office — operates as a separate queue from Registrar.</li>
          <li><strong>Academic Advising (MIU Students):</strong> For invited students attending with a parent or guardian.</li>
        </ul>
      </section>

      <section className="panel help-info-card">
        <h2><QrCode size={18} /> QR Ticket &amp; Late Arrivals</h2>
        <ul className="help-list">
          <li><strong>Single-use pass:</strong> Each booking generates a unique code that confirms check-in once. Ushers can also check you in manually using your ticket number.</li>
          <li><strong>Live wait times:</strong> Queue positions and wait times are live estimates and update as staff call the next ticket.</li>
          <li><strong>Missed your window?</strong> If you arrive late before rebooking, ask the outside usher to admit you. Rebooking for the same service &amp; day opens only after both your window ends and your turn passes (replacing the old QR).</li>
        </ul>
      </section>
    </div>

    <section className="panel help-contact-bar" aria-label="Campus assistance">
      <div>
        <strong>Need help on campus?</strong>
        <p className="muted">Speak with an usher at the location shown on your ticket, or contact MIU directly.</p>
      </div>
      <div className="help-contact-links">
        <a className="button secondary" href="tel:19648"><Phone size={16} /> Hotline 19648</a>
        <a className="button secondary" href="mailto:miu@miuegypt.edu.eg"><Mail size={16} /> miu@miuegypt.edu.eg</a>
      </div>
    </section>
  </div>;
}
