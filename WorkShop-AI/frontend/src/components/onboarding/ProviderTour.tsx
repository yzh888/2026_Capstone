import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import { effectiveWorkspace } from '../../auth/role';
import { onboardingKey } from './useDismissed';
import './onboarding.css';

const routes = ['/provider/account#profile', '/provider/account#services', '/provider/account#availability', '/provider'] as const;
const names = ['profile', 'services', 'hours', 'overview'] as const;
const memory = new Map<string, string>();
export const providerTourKey = (id: string) => `onboarding:provider-tour:v1:${id}`;
function read(key: string) {
  if (memory.has(key)) return memory.get(key);
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  memory.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* Session memory still works. */ }
}
function initialStep(id: string) {
  const stored = read(providerTourKey(id));
  if (stored === 'done' || (!stored && read(onboardingKey(id, 'provider')) === 'true')) return -1;
  return stored && /^[0-3]$/.test(stored) ? Number(stored) : -2;
}
export function ProviderTour() {
  const { user } = useAuth();
  if (!user || effectiveWorkspace(user) !== 'provider') return null;
  return <AccountTour key={user.id} userId={user.id} />;
}
function AccountTour({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(() => initialStep(userId));
  const panel = useRef<HTMLElement>(null);
  const route = location.pathname + location.hash;
  const active = step >= 0;
  const ready = active && route === routes[step];
  const go = (next: number) => {
    write(providerTourKey(userId), String(next));
    setStep(next);
    navigate(routes[next], { replace: true });
  };
  const close = () => {
    write(providerTourKey(userId), 'done');
    write(onboardingKey(userId, 'provider'), 'true');
    setStep(-1);
  };
  useEffect(() => {
    if (step === -2 && (location.pathname === '/provider' || location.pathname === '/provider/')) {
      write(providerTourKey(userId), '0'); setStep(0);
    }
    if (active && route !== routes[step]) navigate(routes[step], { replace: true });
  }, [step, active, route, location.pathname, navigate, userId]);
  useEffect(() => {
    const restart = () => { write(providerTourKey(userId), '0'); setStep(0); navigate(routes[0], { replace: true }); };
    window.addEventListener('provider-tour:start', restart);
    return () => window.removeEventListener('provider-tour:start', restart);
  }, [navigate, userId]);
  useEffect(() => {
    if (!ready) return;
    const root = document.getElementById('root');
    const wasInert = root?.hasAttribute('inert');
    root?.setAttribute('inert', '');
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; panel.current?.focus();
    return () => {
      if (!wasInert) root?.removeAttribute('inert');
      document.body.style.overflow = previousOverflow;
      document.getElementById('workspace-main')?.focus();
    };
  }, [ready, step]);
  if (!ready) return null;
  const name = names[step];
  return createPortal(<div className="provider-tour-scrim">
    <section ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="provider-tour-title" aria-describedby="provider-tour-copy" className="provider-tour-dialog"
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        if (event.key === 'Tab') {
          const controls = panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
          if (!controls?.length) return;
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      }}>
      <div className="provider-tour-top"><span>{t('providerWorkspace.tour.eyebrow')}</span><button type="button" className="provider-tour-close" aria-label={t('providerWorkspace.tour.close')} onClick={close}>×</button></div>
      <div className="provider-tour-number" aria-hidden="true">0{step + 1}</div>
      <p className="provider-tour-location">{t(`providerWorkspace.tour.${name}.location`)}</p>
      <h2 id="provider-tour-title">{t(`providerWorkspace.tour.${name}.title`)}</h2>
      <p id="provider-tour-copy">{t(`providerWorkspace.tour.${name}.copy`)}</p>
      <div className="provider-tour-position" aria-label={t('providerWorkspace.tour.position', { current: step + 1 })}>
        {names.map((item, index) => <span key={item} className={index === step ? 'is-current' : ''} aria-hidden="true" />)}
        <span className="provider-tour-count">{step + 1} / 4</span>
      </div>
      <footer><button type="button" className="provider-tour-skip" onClick={close}>{t('providerWorkspace.tour.skip')}</button><div>
        {step > 0 && <button type="button" className="provider-tour-back" onClick={() => go(step - 1)}>{t('providerWorkspace.tour.back')}</button>}
        <button type="button" className="provider-tour-next" onClick={() => step === 3 ? close() : go(step + 1)}>{t(step === 3 ? 'providerWorkspace.tour.finish' : 'providerWorkspace.tour.next')} <span aria-hidden="true">→</span></button>
      </div></footer>
    </section>
  </div>, document.body);
}
