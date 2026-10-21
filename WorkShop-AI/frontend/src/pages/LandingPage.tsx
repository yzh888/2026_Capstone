import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthLogo } from '../components/AuthLayout';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { categoryLabel } from '../utils/category';

const categories = [
  'Cleaning',
  'Electrician',
  'Plumbing',
  'Locksmith',
  'Air-conditioner Maintenance',
  'Home Appliance Repair',
];

export function LandingPage() {
  const { t } = useTranslation();
  return <main className="landing-page">
    <header className="public-header">
      <Link className="public-brand" to="/" ><AuthLogo /></Link>
      <nav className="public-links">
        <a href="#services">{t('landing.findServices')}</a><a href="#how-it-works">{t('landing.howItWorks')}</a><a href="#providers">{t('landing.becomeProvider')}</a>
      </nav>
      <div className="public-actions"><LanguageSwitcher /><Link to="/login">{t('landing.logIn')}</Link><Link className="public-signup" to="/register">{t('landing.signUp')}</Link></div>
    </header>

    <section className="landing-hero">
      <div className="landing-hero-copy">
        <p className="landing-eyebrow">{t('landing.hero.eyebrow')}</p>
        <h1>{t('landing.hero.title')}</h1>
        <p>{t('landing.hero.copy')}</p>
        <div className="landing-hero-actions"><Link className="landing-primary" to="/register">{t('landing.hero.primary')} <span>→</span></Link><a className="landing-secondary" href="#how-it-works">{t('landing.hero.secondary')}</a></div>
        <small>{t('landing.hero.note')}</small>
      </div>
      <div className="landing-visual" >
        <div className="visual-house"><span className="house-roof" /><span className="house-door" /><i className="house-window window-one" /><i className="house-window window-two" /></div>
        <div className="visual-person"><span className="person-head" /><span className="person-body" /></div>

        <div className="visual-card visual-card-one"><span>✓</span><div><strong>{t('landing.visual.profilesTitle')}</strong><small>{t('landing.visual.profilesCopy')}</small></div></div>
        <div className="visual-card visual-card-two"><span>★</span><div><strong>{t('landing.visual.reviewsTitle')}</strong><small>{t('landing.visual.reviewsCopy')}</small></div></div>
        <span className="visual-sun" /><span className="visual-path" />
      </div>
    </section>

    <section className="landing-section landing-services" id="services">
      <div className="landing-section-heading"><p className="landing-eyebrow">{t('landing.services.eyebrow')}</p><h2>{t('landing.services.title')}</h2><p>{t('landing.services.copy')}</p></div>
      <div className="category-list">{categories.map((name) => <div className="category-item" key={name}><span aria-hidden="true">✦</span><strong>{categoryLabel(name)}</strong></div>)}</div>
      <Link className="landing-text-link" to="/register">{t('landing.services.link')} <span>→</span></Link>
    </section>

    <section className="landing-how" id="how-it-works">
      <div className="landing-section-heading"><p className="landing-eyebrow">{t('landing.howItWorks')}</p><h2>{t('landing.steps.title')}</h2></div>
      <ol className="landing-steps">
        <li><span>01</span><h3>{t('landing.steps.oneTitle')}</h3><p>{t('landing.steps.oneCopy')}</p></li>
        <li><span>02</span><h3>{t('landing.steps.twoTitle')}</h3><p>{t('landing.steps.twoCopy')}</p></li>
        <li><span>03</span><h3>{t('landing.steps.threeTitle')}</h3><p>{t('landing.steps.threeCopy')}</p></li>
      </ol>
    </section>

    <section className="landing-trust">
      <div className="landing-trust-copy"><p className="landing-eyebrow">{t('landing.trust.eyebrow')}</p><h2>{t('landing.trust.title')}</h2><p>{t('landing.trust.copy')}</p></div>
      <ul><li><span>✓</span><div><strong>{t('landing.trust.verificationTitle')}</strong><p>{t('landing.trust.verificationCopy')}</p></div></li><li><span>★</span><div><strong>{t('landing.trust.reviewsTitle')}</strong><p>{t('landing.trust.reviewsCopy')}</p></div></li><li><span>↔</span><div><strong>{t('landing.trust.infoTitle')}</strong><p>{t('landing.trust.infoCopy')}</p></div></li></ul>
    </section>

    <section className="provider-cta" id="providers">
      <div><p className="landing-eyebrow">{t('landing.providers.eyebrow')}</p><h2>{t('landing.providers.title')}</h2><p>{t('landing.providers.copy')}</p><Link className="landing-secondary light" to="/register">{t('landing.becomeProvider')} <span>→</span></Link></div>
      <div className="provider-cta-art" aria-hidden="true"><span /><span /><span /></div>
    </section>

    <section className="landing-final"><h2>{t('landing.final.title')}</h2><p>{t('landing.final.copy')}</p><Link className="landing-primary" to="/register">{t('landing.final.cta')} <span>→</span></Link></section>

    <footer className="public-footer"><div><AuthLogo /><p>{t('landing.footer.tagline')}</p></div><nav><a href="#services">{t('landing.findServices')}</a><a href="#how-it-works">{t('landing.howItWorks')}</a><a href="#providers">{t('landing.footer.forProviders')}</a><Link to="/login">{t('landing.logIn')}</Link><Link to="/register">{t('landing.signUp')}</Link></nav><small>© {new Date().getFullYear()} WorkShop AI</small></footer>
  </main>;
}
