import { Booking } from './Customer.jsx';
import './advising.css';

export default function Advising({ service, showBooking }) {
  return <div className="advising-page"><Booking service={service} showBooking={showBooking} /></div>;
}
