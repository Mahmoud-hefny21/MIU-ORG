export default function SiteFooter({ theme, home }) {
  return <footer className="site-footer">
    <div className="shell footer-inner">
      <div className="footer-main">
        <a className="brand footer-brand" href={home} aria-label="MIU Smart Queue home">
          <span className="footer-logo">
            <img src={theme === 'dark' ? '/brand/miu-logo-white.png' : '/brand/miu-logo-color.webp'} alt="" />
          </span>
          <span><strong>Misr International University</strong><small>MIU Smart Queue</small></span>
        </a>
        <nav className="footer-links" aria-label="Footer navigation">
          <a href="/help">Help</a>
        </nav>
      </div>
      <div className="footer-bottom">
        <p>© 2026 Misr International University. All rights reserved.</p>
        <p className="footer-credit">
          <span>MIU Activities design by</span>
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
