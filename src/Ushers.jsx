import { useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';
import { windowLabel } from './api.js';
import { ErrorNote, Section } from './components.jsx';
import './ushers.css';

export function Arrival({ submit }) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [scanError, setScanError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(null);
  const [lateCandidate, setLateCandidate] = useState(null);
  const scanVersion = useRef(0);

  async function scan(event) {
    const photo = event.target.files?.[0];
    if (!photo) return;
    const version = ++scanVersion.current;
    event.target.value = '';
    setCode('');
    setVerified(null);
    setLateCandidate(null);
    setScanError('');
    setScanning(true);
    let image;
    try {
      image = await createImageBitmap(photo);
      const { default: readQr } = await import('jsqr');
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, 1600 / Math.max(image.width, image.height));
      canvas.width = image.width * ratio;
      canvas.height = image.height * ratio;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const result = readQr(pixels.data, pixels.width, pixels.height);
      if (!result?.data) throw new Error();
      if (version === scanVersion.current) setCode(result.data);
    } catch {
      if (version === scanVersion.current) setScanError('QR code could not be read. Try another photo or enter the manual code.');
    } finally {
      image?.close();
      if (version === scanVersion.current) setScanning(false);
    }
  }

  async function verifyCheckIn({ admitLate = false } = {}) {
    if (busy || scanning) return;
    setBusy(true);
    setVerified(null);
    setScanError('');
    const payload = { code: lateCandidate && admitLate ? lateCandidate.code : code, note: lateCandidate && admitLate ? lateCandidate.note : note, admitLate };
    const result = await submit('/operations/check-in', 'POST', payload, {
      onError(error) {
        if (error.code === 'LATE_ARRIVAL' && error.ticket) {
          setLateCandidate({ code: payload.code, note: payload.note, ticket: error.ticket, message: error.message });
          return true;
        }
        setLateCandidate(null);
        return false;
      },
    });
    setBusy(false);
    if (result) {
      setVerified(result);
      setLateCandidate(null);
      setCode('');
      setNote('');
    }
  }

  return <Section title="Verify a ticket">
    <form className="panel stack usher-form" onSubmit={event => {
      event.preventDefault();
      verifyCheckIn({ admitLate: false });
    }}>
      <label className="scan"><ScanLine size={20} /> Scan a QR photo<input type="file" accept="image/*" capture="environment" onChange={scan} disabled={busy} /></label>
      <ErrorNote message={scanError} />
      <label>Verification code<input name="code" value={code} onChange={event => {
        scanVersion.current++;
        setScanning(false);
        setScanError('');
        setVerified(null);
        setLateCandidate(null);
        setCode(event.target.value);
      }} required autoComplete="off" disabled={busy} /></label>
      <label>Arrival notes<textarea name="note" value={note} onChange={event => setNote(event.target.value)} maxLength="300" rows="3" disabled={busy} /></label>
      <button className="button primary" disabled={busy || scanning}>{busy ? 'Verifying…' : scanning ? 'Reading QR…' : 'Verify arrival'}</button>
      {lateCandidate && (
        <div className="late-arrival-box" role="alert">
          <strong>Late arrival · {lateCandidate.ticket.label}</strong>
          <p>{lateCandidate.ticket.name} · {lateCandidate.ticket.room} · {windowLabel(lateCandidate.ticket.start, lateCandidate.ticket.end)}</p>
          <p className="muted">{lateCandidate.message}</p>
          <div className="late-arrival-actions">
            <button type="button" className="button primary" disabled={busy} onClick={() => verifyCheckIn({ admitLate: true })}>
              {busy ? 'Admitting…' : 'Admit late arrival'}
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setLateCandidate(null)}>Cancel</button>
          </div>
        </div>
      )}
      {verified && (
        <p className="pill" role="status">
          {verified.label} · {verified.name} · {verified.room} · {verified.admittedLate ? 'Admitted late' : 'Checked in'}
        </p>
      )}
    </form>
  </Section>;
}
