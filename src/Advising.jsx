import { Booking } from './Customer.jsx';
import './advising.css';

export default function Advising({ service, showBooking, workspaceRole }) {
  return <div className="advising-page"><Booking service={service} showBooking={showBooking} workspaceRole={workspaceRole} /></div>;
}
