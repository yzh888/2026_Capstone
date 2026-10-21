import { Link } from 'react-router-dom';
import { AuthLogo } from '../components/AuthLayout';
import { trackMarketing, type MarketingSource } from '../lib/analytics';

const categories = [
  ['Cleaning', '✦'],
  ['Electrician', '✦'],
  ['Plumbing', '✦'],
  ['Locksmith', '✦'],
  ['Air-conditioner Maintenance', '✦'],
  ['Home Appliance Repair', '✦'],
];

export function LandingPage() {
  return <main id="landing-main" className="landing-page" onClick={event => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-marketing-source]');
    if (link) trackMarketing('landing_cta', link.dataset.marketingSource as MarketingSource);
  }}>
    <a className="skip-link" href="#landing-content">Skip to content</a>
    <header className="public-header">
      <Link className="public-brand" to="/" ><AuthLogo /></Link>
      <nav className="public-links" aria-label="Main navigation">
        <a href="#services">Find services</a><a href="#how-it-works">How it works</a><a href="#providers">Become a provider</a><Link to="/help">Help Center</Link>
      </nav>
      <div className="public-actions"><Link to="/login">Log in</Link><Link data-marketing-source="header" className="public-signup" to="/register">Sign up</Link></div>
    </header>

    <section className="landing-hero" id="landing-content" tabIndex={-1}>
      <div className="landing-hero-copy">
        <p className="landing-eyebrow">Local help Less guess</p>
        <h1>Find the right local professional for the job.</h1>
        <p>Describe what you need, compare trusted service providers, and move from quote to booking in one clear place.</p>
        <div className="landing-hero-actions"><Link data-marketing-source="hero" className="landing-primary" to="/register">Find local services <span>→</span></Link><a className="landing-secondary" href="#how-it-works">See how it works</a></div>
        <small>Service discovery is available as part of the customer journey after sign-up.</small>
      </div>
      <div className="landing-visual" aria-hidden="true">
        <div className="visual-house"><span className="house-roof" /><span className="house-door" /><i className="house-window window-one" /><i className="house-window window-two" /></div>
        <div className="visual-person"><span className="person-head" /><span className="person-body" /></div>

        <div className="visual-card visual-card-one"><span>✓</span><div><strong>Clear profiles</strong><small>Know who you’re choosing</small></div></div>
        <div className="visual-card visual-card-two"><span>★</span><div><strong>Useful reviews</strong><small>Compare with confidence</small></div></div>
        <span className="visual-sun" /><span className="visual-path" />
      </div>
    </section>

    <section className="landing-section landing-services" id="services">
      <div className="landing-section-heading"><p className="landing-eyebrow">Services near you</p><h2>Help for the jobs that keep life moving</h2><p>Explore the service categories currently available through WorkShop AI.</p></div>
      <div className="category-list">{categories.map(([name, icon]) => <div className="category-item" key={name}><span aria-hidden="true">{icon}</span><strong>{name}</strong></div>)}</div>
      <Link data-marketing-source="services" className="landing-text-link" to="/register">Start finding a provider <span>→</span></Link>
    </section>

    <section className="landing-how" id="how-it-works">
      <div className="landing-section-heading"><p className="landing-eyebrow">How it works</p><h2>From a task on your mind to a job well done</h2></div>
      <ol className="landing-steps">
        <li><span>01</span><h3>Tell us what you need</h3><p>Create a clear service request with the details that matter.</p></li>
        <li><span>02</span><h3>Review your options</h3><p>Compare provider information, quotes, ratings, and reviews.</p></li>
        <li><span>03</span><h3>Book with confidence</h3><p>Choose the right provider and keep the booking organised.</p></li>
      </ol>
    </section>

    <section className="landing-trust">
      <div className="landing-trust-copy"><p className="landing-eyebrow">Confidence at every step</p><h2>Local service decisions should feel clear.</h2><p>WorkShop AI brings the information you need into one straightforward marketplace. AI-assisted discovery is part of the product direction, designed to help understand needs and surface suitable options without replacing your judgment.</p></div>
      <ul><li><span>✓</span><div><strong>Provider verification status</strong><p>See the status presented on provider profiles.</p></div></li><li><span>★</span><div><strong>Ratings and reviews</strong><p>Learn from completed customer experiences.</p></div></li><li><span>↔</span><div><strong>Clear service information</strong><p>Compare services, pricing, and availability.</p></div></li></ul>
    </section>

    <section className="provider-cta" id="providers">
      <div><p className="landing-eyebrow">For local professionals</p><h2>Turn your skills into trusted local work.</h2><p>Create a provider profile, showcase your services, respond to customer needs, and build your reputation over time.</p><Link data-marketing-source="provider" className="landing-secondary light" to="/register">Become a provider <span>→</span></Link></div>
      <div className="provider-cta-art" aria-hidden="true"><span /><span /><span /></div>
    </section>

    <section className="landing-final"><h2>Ready to get that job sorted?</h2><p>Join WorkShop AI and take the first step toward the right local help.</p><Link data-marketing-source="final" className="landing-primary" to="/register">Get started <span>→</span></Link></section>

    <footer className="public-footer"><div><AuthLogo /><p>Trusted local services, made simpler.</p></div><nav aria-label="Footer navigation"><a href="#services">Find services</a><a href="#how-it-works">How it works</a><a href="#providers">For providers</a><Link to="/help">Help Center</Link><Link to="/faq">FAQ</Link><Link to="/help#contact-support">Contact Support</Link><Link to="/login">Log in</Link><Link data-marketing-source="footer" to="/register">Sign up</Link></nav><small>© {new Date().getFullYear()} WorkShop AI</small></footer>
  </main>;
}
