import { ArrowLeft, Building2, CalendarDays, Clock3, CreditCard, GraduationCap, Headphones, HelpCircle, Landmark, LogIn, Mail, MapPin, Phone, QrCode } from 'lucide-react';
import { CampusPhoto } from './components.jsx';

const steps = [
  { n: '1', Icon: LogIn, title: 'Sign in', text: 'Use your applicant account or MIU Google email.' },
  { n: '2', Icon: CalendarDays, title: 'Pick a time', text: 'Select your service and reserve an arrival window.' },
  { n: '3', Icon: QrCode, title: 'Show QR pass', text: 'Scan your ticket with the outside usher on arrival.' },
];

const routes = [
  { Icon: Landmark, name: 'Registrar', audience: 'Applicants', detail: 'American, British & IG: Room 007 · Thanaweya Amma: Room OOB' },
  { Icon: CreditCard, name: 'Tuition Payment', audience: 'Applicants', detail: 'Finance Office · Separate queue' },
  { Icon: GraduationCap, name: 'Academic Advising', audience: 'Students', detail: 'Invited MIU students with a parent or guardian' },
];

const faqs = [
  { q: 'How does my QR pass work?', a: 'It is a single-use pass. Show your QR code or ticket number to the usher when you arrive.' },
  { q: 'Can I cancel or change my time?', a: 'Yes, before check-in. Open your ticket to cancel, or pick another day on the service page to reschedule.' },
  { q: 'What if I arrive late?', a: 'Speak with the outside usher for late admission, or rebook once your window ends and your turn passes.' },
  { q: 'Are wait times exact?', a: 'Wait times are live estimates that update automatically as the queue moves.' },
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
            <p className="intro">Quick guide to booking, tracking your turn, and checking in on campus.</p>
          </div>
        </div>
        <div className="hero-meta service-hub-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
      </div>
    </header>

    <section className="section" aria-label="How it works">
      <h2>How it works</h2>
      <div className="help-steps">
        {steps.map(({ n, Icon, title, text }) => (
          <article className="panel help-step" key={n}>
            <span className="help-step-icon" aria-hidden="true"><Icon size={18} /></span>
            <div>
              <h3><span className="help-step-num">{n}.</span> {title}</h3>
              <p className="muted">{text}</p>
            </div>
          </article>
        ))}
      </div>
    </section>

    <div className="help-grid">
      <section className="panel help-info-card">
        <h2><Building2 size={18} aria-hidden="true" /> Services &amp; Rooms</h2>
        <div className="help-route-list">
          {routes.map(({ Icon, name, audience, detail }) => (
            <div className="help-route-row" key={name}>
              <span className="help-route-icon" aria-hidden="true"><Icon size={17} /></span>
              <div className="help-route-copy">
                <div className="help-route-head">
                  <strong>{name}</strong>
                  <span className="pill">{audience}</span>
                </div>
                <p className="muted">{detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel help-info-card">
        <h2><HelpCircle size={18} aria-hidden="true" /> Common Questions</h2>
        <div className="help-faq-list">
          {faqs.map(({ q, a }) => (
            <details className="help-faq-item" key={q}>
              <summary>{q}</summary>
              <p className="muted">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>

    <section className="help-contact-bar" aria-label="Campus assistance">
      <div className="help-contact-copy">
        <span className="help-contact-icon" aria-hidden="true"><Headphones size={19} /></span>
        <div>
          <strong>Need help on campus?</strong>
          <p>Ask an usher at your room or reach MIU directly.</p>
        </div>
      </div>
      <div className="help-contact-links">
        <a className="button secondary" href="tel:19648"><Phone size={15} aria-hidden="true" /> 19648</a>
        <a className="button secondary" href="mailto:miu@miuegypt.edu.eg"><Mail size={15} aria-hidden="true" /> miu@miuegypt.edu.eg</a>
      </div>
    </section>
  </div>;
}
