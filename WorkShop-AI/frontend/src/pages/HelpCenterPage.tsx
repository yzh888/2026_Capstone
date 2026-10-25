import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AuthLogo } from '../components/AuthLayout';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { formatLocale } from '../i18n';
import { PageMetadata } from '../components/PageMetadata';
import { faqs, guides, helpCategories } from '../content/help';
import { supportContact } from '../lib/supportContact';
import { trackMarketing } from '../lib/analytics';
import { serializeSchema } from '../lib/seo';
import '../help.css';

// The English text stays in content/help.ts (shared with Mobile); each language
// reads its wording from the help locale files by id.
function localizedFaqs(t: TFunction) {
  return faqs.map((item) => ({
    ...item,
    question: t(`help.faqs.${item.id}.question`, { defaultValue: item.question }),
    answer: t(`help.faqs.${item.id}.answer`, { defaultValue: item.answer }),
  }));
}

export function HelpCenterPage({ faqOnly = false }: { faqOnly?: boolean }) {
  const { t } = useTranslation();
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
  // Turkish needs its own case rules: "İ" lowers to "i" and "I" to "ı".
  const locale = formatLocale();
  const visible = localizedFaqs(t).filter(
    (item) =>
      (category === 'all' || item.category === category) &&
      `${item.question} ${item.answer}`
        .toLocaleLowerCase(locale)
        .includes(query.trim().toLocaleLowerCase(locale)),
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
        title={`${faqOnly ? t('help.metaFaqTitle') : t('help.metaTitle')} | WorkShop AI`}
        description={t('help.metaDescription')}
      />
      <a className="skip-link" href="#help-main">
        {t('accessibility.skipToContent')}
      </a>
      <header className="help-header">
        <Link to="/" aria-label={t('help.homeLabel')}>
          <AuthLogo />
        </Link>
        <nav aria-label={t('help.navigation')}>
          <Link to="/help">{t('help.navHelp')}</Link>
          <Link to="/faq">{t('help.navFaq')}</Link>
          <a href="#contact-support">{t('help.navContact')}</a>
          <LanguageSwitcher />
        </nav>
      </header>
      <main id="help-main" tabIndex={-1} className="help-main">
        <div className="help-intro">
          <p className="landing-eyebrow">{t('help.eyebrow')}</p>
          <h1>{faqOnly ? t('help.faqTitle') : t('help.title')}</h1>
          <p>{t('help.intro')}</p>
        </div>
        {!faqOnly && (
          <section aria-labelledby="guides-heading">
            <h2 id="guides-heading">{t('help.guidesHeading')}</h2>
            <div className="help-guides">
              {guides.map((guide) => (
                <article key={guide.id} id={guide.id}>
                  <h3>{t(`help.guides.${guide.id}.title`, { defaultValue: guide.title })}</h3>
                  <ol>
                    {guide.steps.map((step, index) => (
                      <li key={step}>{t(`help.guides.${guide.id}.steps.${index + 1}`, { defaultValue: step })}</li>
                    ))}
                  </ol>
                </article>
              ))}
            </div>
          </section>
        )}
        <section aria-labelledby="faq-heading">
          <h2 id="faq-heading">{t('help.faqHeading')}</h2>
          <label className="help-search">
            {t('help.searchLabel')}
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('help.searchPlaceholder')}
            />
          </label>
          <div
            className="help-categories"
            role="group"
            aria-label={t('help.categoriesLabel')}
          >
            {[{ id: 'all', label: t('help.allQuestions') }, ...helpCategories.map((item) => ({ id: item.id, label: t(`help.categories.${item.id}`, { defaultValue: item.label }) }))].map(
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
            {t('help.resultCount', { count: visible.length })}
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
              <h3>{t('help.emptyTitle')}</h3>
              <p>{t('help.emptyBody')}</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setParams({});
                }}
              >
                {t('help.clearFilters')}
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
            <h2 id="contact-heading">{t('help.contactHeading')}</h2>
            <p>{t('help.contactBody')}</p>
          </div>
          {contact ? (
            <a
              onClick={() => trackMarketing('support_contact', 'help')}
              href={contact}
            >
              {t('help.contactAction')}
            </a>
          ) : (
            <p className="help-contact-status">
              {t('help.notConfigured')}
            </p>
          )}
        </section>
        <Link className="help-back" to="/">
          {t('help.back')}
        </Link>
      </main>
    </div>
  );
}
