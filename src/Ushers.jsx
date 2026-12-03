import { useState } from 'react';
import { ScanLine } from 'lucide-react';
import { ErrorNote, Section } from './components.jsx';
import './ushers.css';

export function Arrival({ submit }) {
  const [code, setCode] = useState('');
  const [scanError, setScanError] = useState('');
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(null);
  async function scan(event) {
    const photo = event.target.files?.[0];
    if (!photo) return;
    setScanError('');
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
      setCode(result.data);
    } catch { setScanError('QR code could not be read. Try another photo or enter the manual code.'); }
    finally { image?.close(); }
  }
  return <Section title="Verify a ticket">
    <form className="panel stack usher-form" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      setBusy(true);
      setVerified(null);
      const result = await submit('/operations/check-in', 'POST', Object.fromEntries(new FormData(form)));
      setBusy(false);
      if (result) { setVerified(result); setCode(''); form.reset(); }
    }}>
      <label className="scan"><ScanLine size={20} /> Scan a QR photo<input type="file" accept="image/*" capture="environment" onChange={scan} /></label>
      <ErrorNote message={scanError} />
      <label>Verification code<input name="code" value={code} onChange={event => setCode(event.target.value)} required autoComplete="off" /></label>
      <label>Arrival notes<textarea name="note" maxLength="300" rows="3" /></label>
      <button className="button primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify arrival'}</button>
      {verified && <p className="pill" role="status">{verified.label} · {verified.name} · {verified.room} · Checked in</p>}
    </form>
  </Section>;
}

