import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AuthLogo } from '../components/AuthLayout';
import { PageMetadata } from '../components/PageMetadata';
import { faqs, guides, helpCategories } from '../content/help';
import { supportContact } from '../lib/supportContact';
import { trackMarketing } from '../lib/analytics';
import { serializeSchema } from '../lib/seo';
import '../help.css';

export function HelpCenterPage({ faqOnly = false }: { faqOnly?: boolean }) {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#contact-support') {
      const target = document.getElementById('contact-support');
      target?.scrollIntoView?.();
      target?.focus({ preventScroll: true });
    }
  }, [hash]);
  const category = helpCategories.some(
    (item) => item.id === params.get('category'),
  )
    ? params.get('category')!
    : 'all';
  const [query, setQuery] = useState('');
  const visible = faqs.filter(
    (item) =>
      (category === 'all' || item.category === category) &&
      `${item.question} ${item.answer}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const contact = supportContact(
    import.meta.env.VITE_SUPPORT_EMAIL,
    import.meta.env.VITE_SUPPORT_URL,
  );
  return (
    <div className="help-page">
      {faqOnly && visible.length > 0 && (
        <script type="application/ld+json">
          {serializeSchema({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: visible.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: item.answer },
            })),
          })}
        </script>
      )}
      <PageMetadata
        title={`${faqOnly ? 'Frequently asked questions' : 'Help Center'} | WorkShop AI`}
        description="Find answers about your account, service requests, quotes and bookings, with guides for customers and service providers."
      />
      <a className="skip-link" href="#help-main">
        Skip to content
      </a>
      <header className="help-header">
        <Link to="/" aria-label="WorkShop AI home">
          <AuthLogo />
        </Link>
        <nav aria-label="Help navigation">
          <Link to="/help">Help Center</Link>
          <Link to="/faq">FAQ</Link>
          <a href="#contact-support">Contact Support</a>
        </nav>
      </header>
      <main id="help-main" tabIndex={-1} className="help-main">
        <div className="help-intro">
          <p className="landing-eyebrow">A little guidance goes a long way</p>
          <h1>{faqOnly ? 'Frequently asked questions' : 'How can we help?'}</h1>
          <p>
            Clear answers and practical steps for customers and local
            professionals.
          </p>
        </div>
        {!faqOnly && (
          <section aria-labelledby="guides-heading">
            <h2 id="guides-heading">Start with a guide</h2>
            <div className="help-guides">
              {guides.map((guide) => (
                <article key={guide.id} id={guide.id}>
                  <h3>{guide.title}</h3>
                  <ol>
                    {guide.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </article>
              ))}
            </div>
          </section>
        )}
        <section aria-labelledby="faq-heading">
          <h2 id="faq-heading">Browse common questions</h2>
          <label className="help-search">
            Search questions
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Try quotes, bookings or account"
            />
          </label>
          <div
            className="help-categories"
            role="group"
            aria-label="Question categories"
          >
            {[{ id: 'all', label: 'All questions' }, ...helpCategories].map(
              (item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={category === item.id}
                  onClick={() => {
                    setParams(item.id === 'all' ? {} : { category: item.id });
                    trackMarketing('help_category', 'help');
                  }}
                >
                  {item.label}
                </button>
              ),
            )}
          </div>
          <p className="help-count" role="status">
            {visible.length} {visible.length === 1 ? 'question' : 'questions'}{' '}
            found
          </p>
          {visible.length ? (
            <div className="help-questions">
              {visible.map((item) => (
                <details key={item.id}>
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          ) : (
            <div className="help-empty">
              <h3>No matching questions</h3>
              <p>Try a different phrase or browse all questions.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setParams({});
                }}
              >
                Clear search and filters
              </button>
            </div>
          )}
        </section>
        <section
          id="contact-support"
          tabIndex={-1}
          className="help-contact"
          aria-labelledby="contact-heading"
        >
          <div>
            <h2 id="contact-heading">Need more help?</h2>
            <p>
              Include the page name, what you were trying to do and any error
              message. Do not include passwords, card details or identity
              documents.
            </p>
          </div>
          {contact ? (
            <a
              onClick={() => trackMarketing('support_contact', 'help')}
              href={contact}
            >
              Contact Support →
            </a>
          ) : (
            <p className="help-contact-status">
              Direct support is not available yet. You can use the guides and
              troubleshooting answers above.
            </p>
          )}
        </section>
        <Link className="help-back" to="/">
          Back to WorkShop AI
        </Link>
      </main>
    </div>
  );
}
