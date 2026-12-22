import { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Camera, CameraOff, CheckCircle2, CalendarDays, FileText, MapPin, ScanLine, Search, Ticket, Upload, UserRound } from 'lucide-react';
import { api, date, time } from './api.js';
import { decodeMiuCircleCode } from './circle-decoder.js';
import { ErrorNote, Section } from './components.jsx';
import { formatMiuId } from './miu-id.js';
import VisitFields from './VisitFields.jsx';
import './ushers.css';

const statusLabels = {
  booked: 'Confirmed',
  checked_in: 'Checked in',
  called: 'Now serving',
  skipped: 'Waiting to return',
  completed: 'Completed',
  replaced: 'Replaced',
};

const roleNames = {
  applicant: 'Accepted Applicant',
  student: 'MIU Student',
};

const checkInClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function Arrival({ submit, services = [] }) {
  const [visit, setVisit] = useState({});
  const [routing, setRouting] = useState({ service: '', room: '' });
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [scanError, setScanError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(null);
  const [lateCandidate, setLateCandidate] = useState(null);

  const scanVersion = useRef(0);
  const lookupVersion = useRef(0);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(0);
  const canvasRef = useRef(null);

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const inspectCode = useCallback(async rawCode => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    const version = ++lookupVersion.current;
    setLookingUp(true);
    setPreview(null);
    setNote('');
    setVisit({});
    setRouting({ service: '', room: '' });
    setScanError('');
    setVerified(null);
    setLateCandidate(null);
    try {
      const ticket = await api('/operations/lookup', 'POST', { code: trimmed });
      if (version === lookupVersion.current) {
        setPreview(ticket);
        setVisit(ticket.visit ?? {});
        setNote(ticket.note ?? '');
        setRouting({ service: '', room: '' });
      }
    } catch (error) {
      if (version === lookupVersion.current) {
        setPreview(null);
        setScanError(error.message);
      }
    } finally {
      if (version === lookupVersion.current) setLookingUp(false);
    }
  }, []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError('Live camera is not supported in this browser. Use Upload QR photo or enter the manual code.');
      return;
    }
    setScanError('');
    setVerified(null);
    setLateCandidate(null);
    setPreview(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      const { default: readQr } = await import('jsqr');
      let lastScan = 0;

      const tick = now => {
        if (!streamRef.current) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0 && now - lastScan >= 120) {
          lastScan = now;
          const canvas = canvasRef.current || (canvasRef.current = document.createElement('canvas'));
          const ratio = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
          const w = Math.round(video.videoWidth * ratio);
          const h = Math.round(video.videoHeight * ratio);
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, w, h);
          const frame = ctx.getImageData(0, 0, w, h);
          const decoded = decodeMiuCircleCode(frame.data, w, h) || readQr(frame.data, w, h, { inversionAttempts: 'dontInvert' })?.data;
          if (decoded) {
            stopCamera();
            setCode(decoded);
            inspectCode(decoded);
            return;
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      // Wait a tick for <video> to mount, then attach stream
      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          videoRef.current.play().catch(() => {});
          rafRef.current = requestAnimationFrame(tick);
        }
      });
    } catch {
      stopCamera();
      setScanError('Could not access camera. Allow camera permission in your browser or upload a QR photo.');
    }
  }

  async function scanPhoto(event) {
    const photo = event.target.files?.[0];
    if (!photo) return;
    stopCamera();
    const version = ++scanVersion.current;
    event.target.value = '';
    setCode('');
    setVerified(null);
    setLateCandidate(null);
    setPreview(null);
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
      const decoded = decodeMiuCircleCode(pixels.data, pixels.width, pixels.height) || readQr(pixels.data, pixels.width, pixels.height)?.data;
      if (!decoded) throw new Error();
      if (version === scanVersion.current) {
        setCode(decoded);
        inspectCode(decoded);
      }
    } catch {
      if (version === scanVersion.current) setScanError('QR code could not be read. Try another photo or enter the manual code.');
    } finally {
      image?.close();
      if (version === scanVersion.current) setScanning(false);
    }
  }

  async function verifyCheckIn({ admitLate = false } = {}) {
    if (busy || scanning || lookingUp || (!preview && !lateCandidate)) return;
    setBusy(true);
    setVerified(null);
    setScanError('');
    const payload = {
      code: lateCandidate && admitLate ? lateCandidate.code : code,
      note,
      admitLate,
      ...(Object.values(visit).some(Boolean) && { visit }),
      ...(routing.service && routing),
    };
    const result = await submit('/operations/check-in', 'POST', payload, {
      onError(error) {
        if (error.code === 'LATE_ARRIVAL' && error.ticket) {
          setLateCandidate({ code: payload.code, message: error.message });
          return true;
        }
        setLateCandidate(null);
        setScanError(error.message);
        return true;
      },
    });
    setBusy(false);
    if (result) {
      setVerified(result);
      setLateCandidate(null);
      setPreview(null);
      setCode('');
      setNote('');
      setVisit({});
      setRouting({ service: '', room: '' });
    }
  }

  const canDirectCheckIn = preview && preview.isToday && preview.status === 'booked' && !preview.isLate;
  const needsLateAdmission = preview && preview.isToday && preview.status === 'booked' && preview.isLate;
  const blockedReason = preview && (
    preview.status === 'replaced'
      ? 'This QR was replaced by a newer reservation and cannot check in.'
      : preview.status !== 'booked'
        ? `This ticket is already marked ${statusLabels[preview.status] || preview.status}${preview.checkedInAt ? ` (checked in at ${checkInClock.format(new Date(preview.checkedInAt))})` : ''}.`
        : !preview.isToday
          ? `This booking is for ${date(preview.day)}, not today.`
          : ''
  );

  return <Section title="Verify a ticket">
    <form className="panel stack usher-form" onSubmit={event => {
      event.preventDefault();
      if (busy || scanning || lookingUp) return;
      if (canDirectCheckIn && !lateCandidate) verifyCheckIn();
      else if (!preview) inspectCode(code);
    }}>
      {(!preview || blockedReason || cameraOpen) && <div className="scanner-toolbar">
        <button
          type="button"
          className="button primary"
          disabled={busy || scanning}
          onClick={cameraOpen ? stopCamera : startCamera}
        >
          {cameraOpen ? <><CameraOff size={18} /> Stop camera</> : <><Camera size={18} /> Scan QR</>}
        </button>
        <label className="button secondary scan-upload-btn">
          <Upload size={17} /> Upload QR photo
          <input type="file" accept="image/*" capture="environment" onChange={scanPhoto} disabled={busy} />
        </label>
      </div>}

      {cameraOpen && (
        <div className="camera-stage" aria-label="Live QR camera scanner">
          <video ref={videoRef} playsInline muted autoPlay />
          <div className="camera-reticle" aria-hidden="true" />
          <p className="camera-hint"><ScanLine size={15} /> Point camera at any MIU Smart Queue QR code</p>
        </div>
      )}

      <div className="code-lookup-row">
        <label>Ticket number or QR code
          <input name="code" placeholder="e.g. A001" value={code} onChange={event => {
            scanVersion.current++;
            lookupVersion.current++;
            setLookingUp(false);
            setScanning(false);
            setScanError('');
            setVerified(null);
            setLateCandidate(null);
            setPreview(null);
            setNote('');
            setVisit({});
            setRouting({ service: '', room: '' });
            setCode(event.target.value);
          }} required autoComplete="off" disabled={busy} />
        </label>
        {!preview && <button type="submit" className="button secondary code-lookup-btn" disabled={!code.trim() || lookingUp || busy || scanning}>
          <Search size={16} /> {lookingUp ? 'Finding ticket…' : 'Find ticket'}
        </button>}
      </div>
      <ErrorNote message={scanError} />
      {lookingUp && <p role="status">Reading ticket details…</p>}

      {preview && (
        <article className={`scanned-ticket-card ${blockedReason ? 'is-blocked' : needsLateAdmission ? 'is-late' : 'is-valid'}`}>
          <header className="scanned-ticket-head">
            <div>
              <span className="scanned-ticket-label">{preview.label}</span>
              <strong>{preview.name}</strong>
              <span className="muted">
                <UserRound size={14} /> {preview.test ? 'Placement test applicant' : roleNames[preview.role] || 'MIU User'}{preview.contact ? ` · ${preview.contact}` : ''}
              </span>
            </div>
            <span className="pill">{needsLateAdmission ? 'Late arrival' : statusLabels[preview.status] || preview.status}</span>
          </header>
          <dl className="scanned-ticket-meta">
            {preview.visit?.studentId && <div><dt>MIU ID</dt><dd><Ticket size={14} aria-hidden="true" /> {formatMiuId(preview.visit.studentId)}</dd></div>}
            {(preview.visit?.faculty || preview.visit?.major) && (
              <div><dt>Faculty</dt><dd><Building2 size={14} aria-hidden="true" /> {[preview.visit.faculty, preview.visit.major].filter(Boolean).join(' · ')}</dd></div>
            )}
            <div><dt>Service</dt><dd>{preview.serviceName}</dd></div>
            {preview.test && <>
              <div><dt>Test</dt><dd>{preview.test.type}</dd></div>
              <div><dt>Test time</dt><dd>{time(preview.start)}</dd></div>
              <div><dt>Applicant no.</dt><dd>{preview.test.applicantNumber}</dd></div>
            </>}
            <div><dt>Location</dt><dd><MapPin size={14} aria-hidden="true" /> {preview.room}</dd></div>
            <div><dt>Arrival day</dt><dd><CalendarDays size={14} aria-hidden="true" /> {date(preview.day)}</dd></div>
            {preview.education && <div><dt>System</dt><dd>{preview.education}</dd></div>}
            {!preview.test && preview.visit?.purpose && <div className="is-full"><dt>Visit purpose</dt><dd><FileText size={14} aria-hidden="true" /> {preview.visit.purpose}</dd></div>}
            {preview.note && <div className="is-full"><dt>Notes</dt><dd>{preview.note}</dd></div>}
            {preview.fileRequirement && <div className="is-full"><dt>File preparation</dt><dd>{preview.fileRequirement}</dd></div>}
          </dl>
          {blockedReason && <p className="error" role="alert">{blockedReason}</p>}
          <button type="button" className="text-button" disabled={busy} onClick={() => {
            lookupVersion.current++;
            setPreview(null); setLateCandidate(null); setCode(''); setNote(''); setVisit({}); setRouting({ service: '', room: '' });
          }}>Check another ticket</button>
        </article>
      )}

      {!blockedReason && preview && <details>
        <summary>Edit visit details or add a note</summary>
        <VisitFields visit={visit} onChange={(field, value) => setVisit(current => ({ ...current, [field]: value }))} />
        {preview?.status === 'booked' && !preview.test && <div className="admissions-fields">
          <label>Change service or room<select value={routing.service} onChange={event => setRouting({ service: event.target.value, room: '' })}>
            <option value="">Keep booked service and room</option>
            {services.filter(service => !['online', 'unavailable'].includes(service.mode)).map(service =>
              <option key={service.id} value={service.id}>{service.name}</option>)}
          </select></label>
          {routing.service && <label>Destination room<select value={routing.room} onChange={event => setRouting(previous => ({ ...previous, room: event.target.value }))}>
            <option value="">Use service routing</option>
            {services.find(service => service.id === routing.service)?.rooms.map(room => <option key={room}>{room}</option>)}
          </select></label>}
        </div>}
        <label>Arrival notes<textarea name="note" value={note} onChange={event => setNote(event.target.value)} maxLength="300" rows="3" disabled={busy} /></label>
      </details>}

      {canDirectCheckIn && !lateCandidate && (
        <button className="button primary usher-confirm" disabled={busy || scanning || lookingUp}>
          {busy ? 'Checking in…' : `Confirm check-in · ${preview.label}`}
        </button>
      )}

      {(needsLateAdmission || lateCandidate) && (
        <div className="late-arrival-box" role="alert">
          <p className="muted">{lateCandidate?.message || (preview?.test ? 'This test has already started.' : 'Visiting hours have ended.')}</p>
          <div className="late-arrival-actions">
            <button type="button" className="button primary" disabled={busy} onClick={() => verifyCheckIn({ admitLate: true })}>
              {busy ? 'Admitting…' : 'Admit late arrival'}
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => { setLateCandidate(null); setPreview(null); }}>Cancel</button>
          </div>
        </div>
      )}

      {verified && (
        <p className="pill" role="status">
          <CheckCircle2 size={16} /> {verified.label} · {verified.name} · {verified.room} · {verified.admittedLate ? 'Admitted late' : 'Checked in'}
        </p>
      )}
    </form>
  </Section>;
}
