import { ArrowLeft } from 'lucide-react';
import { Section } from './components.jsx';

export default function Help({ home }) {
  return <div className="workspace">
    <a className="text-button back" href={home}><ArrowLeft size={17} /> Home</a>
    <h1>Smart Queue Help</h1>
    <Section title="How do I book a visit?">
      <p>Sign in, open Services, and choose a service. Select an available arrival window and confirm your reservation.</p>
    </Section>
    <Section title="Which services can I book?">
      <p>Accepted applicants can book Registrar or Tuition Payment. For Registrar, select your educational system to see your assigned room. Invited MIU students can book Academic Advising.</p>
    </Section>
    <Section title="Where is my ticket?">
      <p>Open My tickets to see your queue number, arrival window and location. Show the QR code to staff when you arrive. If the QR code is hard to scan, open the manual verification code on the ticket.</p>
    </Section>
    <Section title="How can I track my turn?">
      <p>Open your ticket or the service’s live queue to see the number being served and the estimated wait.</p>
    </Section>
    <Section title="What if I need help on campus?">
      <p>Ask an usher at the service location shown on your ticket.</p>
    </Section>
  </div>;
}
