import { useState } from 'react';
import { ErrorNote, Section, useData } from './components.jsx';
import { FacultySelect } from './CustomerDetails.jsx';

const modes = { physical: 'Physical bookings', online: 'Online instructions only', both: 'Online and physical', unavailable: 'Temporarily unavailable' };
const staffRoles = { registrar: 'Registrar staff', finance_staff: 'Finance staff', advising_staff: 'Advising staff' };

function ServiceSettings({ serviceKey, service, save, busy }) {
  const [routing, setRouting] = useState(service?.routing ?? []);
  return <form className="panel stack" onSubmit={event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const rooms = (values.rooms ?? '').split(',').map(room => room.trim()).filter(Boolean);
    save('/admissions/configuration/services/' + (serviceKey || values.id.trim()), { ...values, rooms, routing, waitForFile: values.waitForFile === 'on' });
  }}>
    <div className="admissions-fields">
      {!serviceKey && <label>Service identifier<input name="id" pattern="[a-z][a-z0-9_-]{1,35}" required /></label>}
      <label>Service name<input name="name" maxLength={100} defaultValue={service?.name} required /></label>
      <label>Queue prefix<input name="prefix" maxLength={8} defaultValue={service?.prefix} required /></label>
      <label>Service code<input name="code" maxLength={8} defaultValue={service?.code} /></label>
      <label>Default room<input name="location" maxLength={100} defaultValue={service?.location} required /></label>
      <label>Also served in rooms<input name="rooms" maxLength={600} placeholder="e.g. 5066, 5067" defaultValue={(service?.rooms ?? []).join(', ')} /></label>
      <label>File requirement<input name="fileRequirement" maxLength={120} defaultValue={service?.fileRequirement} /></label>
      <label>Audience<select name="role" defaultValue={service?.role}><option value="applicant">Applicants</option><option value="student">Students</option></select></label>
      <label>Staff role<select name="staffRole" defaultValue={service?.staffRole ?? ''}>
        <option value="">Existing role or no staff assignment</option>
        {Object.entries(staffRoles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      <label>Availability<select name="mode" defaultValue={service?.mode ?? 'physical'}>
        {Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
    </div>
    <label>Description<textarea name="description" maxLength={400} defaultValue={service?.description} /></label>
    <label>Instructions<textarea name="instructions" maxLength={1500} defaultValue={service?.instructions} /></label>
    <label>Official online URL<input name="onlineUrl" type="url" maxLength={500} defaultValue={service?.onlineUrl} /></label>
    <label className="admissions-checkbox"><input name="waitForFile" type="checkbox" defaultChecked={service?.waitForFile} /> Require file ready before calling the ticket</label>
    {routing.map((rule, index) => <div className="admissions-fields" key={index}>
      {['faculty', 'major', 'room'].map(field => {
        const change = value => setRouting(items => items.map((item, cursor) => cursor === index ? { ...item, [field]: value } : item));
        return <label key={field}>{field[0].toUpperCase() + field.slice(1)}
          {field === 'faculty'
            ? <FacultySelect staff name="" value={rule.faculty ?? ''} placeholder="Any faculty" onChange={change} />
            : <input value={rule[field]} maxLength={100} required={field === 'room'} onChange={event => change(event.target.value)} />}
        </label>;
      })}
      <button className="button secondary" type="button" onClick={() => setRouting(items => items.filter((_, cursor) => cursor !== index))}>Remove rule</button>
    </div>)}
    <div className="admissions-actions">
      <button className="button secondary" type="button" onClick={() => setRouting(items => [...items, { faculty: '', major: '', room: '' }])}>Add routing rule</button>
      <button className="button primary" disabled={busy}>Save service</button>
    </div>
  </form>;
}

export default function AdmissionsConfiguration({ seasons, submit, busy }) {
  const { data, error, reload } = useData('/admissions/configuration');
  const [serviceKey, setServiceKey] = useState('');
  const [room, setRoom] = useState('');
  const [staff, setStaff] = useState('');
  const save = async (path, input) => {
    if (await submit(path, 'PUT', input)) reload();
  };
  if (error) return <ErrorNote message={error} />;
  if (!data) return null;
  const service = data.services[serviceKey];
  const configuration = data.numbering[room];
  const dayStart = [Math.floor(data.operationalDayStart / 60), data.operationalDayStart % 60].map(value => String(value).padStart(2, '0')).join(':');
  return <>
    <Section title="Services">
      <div className="panel admissions-toolbar">
        <div className="admissions-toolbar-left">
          <label>Select service<select value={serviceKey} onChange={event => setServiceKey(event.target.value)}>
            <option value="">New service</option>
            {Object.entries(data.services).map(([key, service]) => <option key={key} value={key}>{service.name}</option>)}
          </select></label>
        </div>
      </div>
      <ServiceSettings key={serviceKey + JSON.stringify(service)} serviceKey={serviceKey} service={service} save={save} busy={busy} />
    </Section>
    <Section title="Rooms, schedule reset & staff access">
      <div className="admissions-grid-2">
        <form className="panel admissions-card" onSubmit={event => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          save('/admissions/configuration/numbering', { ...values, first: Number(values.first), last: Number(values.last), digits: Number(values.digits || 0) });
        }}>
          <div className="admissions-card-head">
            <h3>Room numbering</h3>
            <span className="pill">{data.rooms.length} rooms</span>
          </div>
          <label>Room<select name="room" value={room} onChange={event => setRoom(event.target.value)} required>
            <option value="">Choose a room</option>
            {data.rooms.map(item => <option key={item}>{item}</option>)}
          </select></label>
          {room && <div className="admissions-fields" key={room + JSON.stringify(configuration)}>
            <label>First number<input name="first" type="number" min="1" max="999999" defaultValue={configuration?.first} required /></label>
            <label>Last number<input name="last" type="number" min="1" max="999999" defaultValue={configuration?.last} required /></label>
            <label>Display prefix<input name="prefix" maxLength={13} placeholder="e.g. 5066-" defaultValue={configuration?.prefix} /></label>
            <label>Digits<input name="digits" type="number" min="0" max="6" placeholder="4 gives 0001" defaultValue={configuration?.digits ?? ''} /></label>
            <label>Reset<select name="reset" defaultValue={configuration?.reset ?? 'daily'}>
              <option value="daily">Daily</option><option value="yearly">Calendar year</option>
              <option value="season">Selected season</option><option value="never">Never</option>
            </select></label>
            <label>Season for seasonal numbering<select name="seasonId" defaultValue={configuration?.seasonId ?? ''}>
              <option value="">Choose a season</option>
              {seasons.map(season => <option key={season.id} value={season.id}>{season.name}</option>)}
            </select></label>
          </div>}
          {room && !configuration && <p className="muted">This room currently uses existing service numbering.</p>}
          <button className="button primary" disabled={!room || busy}>Save numbering</button>
        </form>

        <div className="stack">
          <form className="panel admissions-card" onSubmit={event => {
            event.preventDefault();
            save('/admissions/configuration/operational-day', { start: new FormData(event.currentTarget).get('start') });
          }}>
            <h3>Operational day reset</h3>
            <label>Task access resets at Cairo time<input type="time" name="start" key={dayStart} defaultValue={dayStart} required /></label>
            <button className="button primary" disabled={busy}>Save access reset time</button>
          </form>

          <form className="panel admissions-card" onSubmit={event => {
            event.preventDefault();
            save('/admissions/configuration/staff-rooms', { accountId: staff, rooms: new FormData(event.currentTarget).getAll('rooms') });
          }}>
            <h3>Staff room access</h3>
            <label>Staff member<select value={staff} onChange={event => setStaff(event.target.value)} required>
              <option value="">Choose staff</option>
              {data.staff.map(item => <option value={item.id} key={item.id}>{item.name} · {staffRoles[item.role]}</option>)}
            </select></label>
            {staff && <fieldset key={staff + JSON.stringify(data.staffRooms[staff])}><legend>Authorized rooms</legend>
              <div className="admissions-actions">
                {data.rooms.map(item => <label className="admissions-checkbox" key={item}>
                  <input type="checkbox" name="rooms" value={item} defaultChecked={(data.staffRooms[staff] ?? []).includes(item)} /> {item}
                </label>)}
              </div>
            </fieldset>}
            <button className="button primary" disabled={!staff || busy}>Save room access</button>
          </form>
        </div>
      </div>
    </Section>
  </>;
}
