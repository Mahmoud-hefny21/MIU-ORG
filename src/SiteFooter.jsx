import { ChevronDown, Mail, MapPin, Phone, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const mobileNumbers = [
  '01006069898',
  '01002850013', '01002850015', '01002850016', '01002850017',
  '01063109035', '01096476118',
  '01201333390', '01201333393', '01201333395', '01201333396',
];

export default function SiteFooter({ theme, home }) {
  const [contactOpen, setContactOpen] = useState(false);
  const footerBottomRef = useRef(null);

  useEffect(() => {
    const el = footerBottomRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    let footerInView = false;
    const sync = () => {
      document.body.classList.toggle('hide-bottom-nav', footerInView && window.scrollY > 12);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        footerInView = Boolean(entry?.isIntersecting);
        sync();
      },
      { rootMargin: '0px 0px 16px 0px', threshold: 0 },
    );
    observer.observe(el);
    window.addEventListener('scroll', sync, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', sync);
      document.body.classList.remove('hide-bottom-nav');
    };
  }, []);

  return <footer className="site-footer">
    <div className="shell footer-inner">
      <div className="footer-main">
        <a className="brand footer-brand" href={home} aria-label="MIU Smart Queue home">
          <span className="footer-logo">
            <img src={theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp'} alt="" />
          </span>
          <span><strong>Misr International University</strong><small>MIU Smart Queue</small></span>
        </a>
        <div className="footer-actions">
          <nav className="footer-links" aria-label="Footer navigation">
            <a href="/help">Help</a>
            <a href="https://www.miuegypt.edu.eg/">MIU website</a>
          </nav>
          <button
            type="button"
            className="footer-contact-toggle"
            aria-expanded={contactOpen}
            aria-controls="footer-contact"
            onClick={() => setContactOpen(open => !open)}
          >
            <Phone aria-hidden="true" /> Contact MIU <ChevronDown className="footer-contact-chevron" aria-hidden="true" />
          </button>
        </div>
      </div>
      <address id="footer-contact" className="footer-contact" aria-label="MIU contact information" hidden={!contactOpen}>
        <div className="footer-contact-row">
          <MapPin aria-hidden="true" />
          <a href="https://maps.app.goo.gl/CWtqabxjFR9Bzrbo6">Km 28, Cairo - Ismailia Desert Road, Cairo</a>
        </div>
        <div className="footer-contact-row">
          <Phone aria-hidden="true" />
          <a href="tel:19648">Hotline: 19-MIU / 19648</a>
        </div>
        <div className="footer-contact-row">
          <Printer aria-hidden="true" />
          <span>Fax: (+202) 24772038</span>
        </div>
        <div className="footer-contact-row">
          <Mail aria-hidden="true" />
          <a href="mailto:miu@miuegypt.edu.eg">miu@miuegypt.edu.eg</a>
        </div>
        <div className="footer-contact-row footer-contact-mobile">
          <Phone aria-hidden="true" />
          <ul aria-label="Mobile numbers">
            {mobileNumbers.map(number => (
              <li key={number}><a href={`tel:+20${number.slice(1)}`}>{number}</a></li>
            ))}
          </ul>
        </div>
      </address>
      <div className="footer-bottom" ref={footerBottomRef}>
        <p>© 2026 Misr International University. All rights reserved.</p>
        <p className="footer-credit">
          <span>Designed &amp; developed by</span>
          <span className="footer-authors">
            <a href="https://www.linkedin.com/in/mahmoud-hefny-1264763b0">Mahmoud Mohamed Hefny</a>
            <span>&amp;</span>
            <a href="https://www.linkedin.com/in/rozan-tarek/">Rozan Tarek Kotb</a>
          </span>
        </p>
      </div>
    </div>
  </footer>;
}
