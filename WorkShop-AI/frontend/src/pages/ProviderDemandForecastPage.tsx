import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { demandForecastApi, type DemandCatalogue, type DemandForecast } from '../api/demandForecast';
import { formatLocale } from '../i18n';
import { messageForError } from '../utils/errors';
import { categoryLabel } from '../utils/category';

export function ProviderDemandForecastPage() {
  const { t } = useTranslation();
  const [catalogue, setCatalogue] = useState<DemandCatalogue | null>(null);
  const [category, setCategory] = useState('plumbing');
  const [region, setRegion] = useState('');
  const [days, setDays] = useState(7);
  const [result, setResult] = useState<DemandForecast | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void demandForecastApi.catalogue(controller.signal)
      .then((value) => {
        setCatalogue(value);
        setCategory(value.supportedCategories[0] ?? '');
        setRegion(value.regions.includes('Şahinbey') ? 'Şahinbey' : value.regions[0] ?? '');
      })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); });
    return () => controller.abort();
  }, []);

  const maximum = useMemo(
    () => Math.max(1, ...(result?.forecast.map((point) => point.high) ?? [])),
    [result],
  );
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try { setResult(await demandForecastApi.forecast(category, region, days)); }
    catch (caught) { setError(caught); }
    finally { setBusy(false); }
  };

  return <main className="business-page">
    <div className="wide-shell">
      <section className="business-card form-card demand-forecast-card">
        <p className="business-kicker">{t('providerWorkspace.demandForecast.kicker')}</p>
        <h1>{t('providerWorkspace.demandForecast.title')}</h1>
        <p>{t('providerWorkspace.demandForecast.intro')}</p>
        <form className="business-form demand-forecast-form" onSubmit={submit}>
          <label>{t('providerWorkspace.demandForecast.category')}
            <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={!catalogue || busy}>
              {(catalogue?.supportedCategories ?? []).map((value) => <option key={value} value={value}>{categoryLabel(value, value)}</option>)}
            </select>
          </label>
          <label>{t('providerWorkspace.demandForecast.region')}
            <select value={region} onChange={(event) => setRegion(event.target.value)} disabled={!catalogue || busy}>
              {(catalogue?.regions ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>{t('providerWorkspace.demandForecast.days')}
            <select value={days} onChange={(event) => setDays(Number(event.target.value))} disabled={busy}>
              {[7, 14, 30].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <button className="primary" disabled={!catalogue || !category || !region || busy}>
            {busy ? t('providerWorkspace.demandForecast.loading') : t('providerWorkspace.demandForecast.run')}
          </button>
        </form>
        {error ? <p className="error" role="alert">{messageForError(error)}</p> : null}
        {result ? <section className="demand-forecast-results" aria-live="polite">
          <div className="global-notice"><strong>{t('providerWorkspace.demandForecast.proxyTitle')}</strong> {result.model.notice === 'Demo estimate only. This municipal proxy is not commercial marketplace demand and must be recalibrated with WorkShop requests and bookings.' ? t('providerWorkspace.demandForecast.proxyNotice') : result.model.notice}</div>
          <h2>{t('providerWorkspace.demandForecast.resultTitle')}</h2>
          <div className="demand-bars">
            {result.forecast.map((point) => <div className="demand-bar-row" key={point.date}>
              <time dateTime={point.date}>{new Date(`${point.date}T00:00:00`).toLocaleDateString(formatLocale(), { month: 'short', day: 'numeric' })}</time>
              <span className="demand-bar-track" aria-hidden="true"><span style={{ width: `${Math.max(2, point.predicted / maximum * 100)}%` }} /></span>
              <strong>{point.predicted.toLocaleString(formatLocale())}</strong>
              <small>{t('providerWorkspace.demandForecast.range', { low: point.low, high: point.high })}</small>
            </div>)}
          </div>
          <p className="hint">{t('providerWorkspace.demandForecast.model', { name: result.model.name, date: result.model.trainingEnd })}</p>
        </section> : null}
      </section>
    </div>
  </main>;
}
