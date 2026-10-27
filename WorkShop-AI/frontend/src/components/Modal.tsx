import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import './modal.css';

/** Local action dialog. Backdrop clicks deliberately do not discard edits. */
export function Modal({ title, description, closeLabel, busy = false, onClose, children, footer }: {
  title: string; description?: string; closeLabel?: string; busy?: boolean; onClose: () => void;
  children: ReactNode; footer: ReactNode;
}) {
  const { t } = useTranslation();
  const titleId = useId(), descriptionId = useId();
  const dialog = useRef<HTMLElement>(null);
  const [host] = useState(() => document.createElement('div'));
  const latest = useRef({ busy, onClose });
  useLayoutEffect(() => { latest.current = { busy, onClose }; });
  useLayoutEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.appendChild(host);
    const background = [...document.body.children].filter(el => el !== host) as HTMLElement[];
    const inert = background.map(el => el.inert);
    background.forEach(el => { el.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    const focusables = () => [...(dialog.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') || [])].filter(el => !el.hidden && el.getAttribute('aria-hidden') !== 'true').sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!latest.current.busy) latest.current.onClose(); }
      if (event.key === 'Tab') {
        const elements = focusables(), first = elements[0], last = elements[elements.length - 1];
        if (!first) { event.preventDefault(); dialog.current?.focus(); }
        else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
      }
    }
    function containFocus(event: FocusEvent) { if (!dialog.current?.contains(event.target as Node)) dialog.current?.focus(); }
    document.addEventListener('keydown', keydown);
    document.addEventListener('focusin', containFocus);
    return () => {
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('focusin', containFocus);
      background.forEach((el, i) => { el.inert = inert[i]; });
      document.body.style.overflow = overflow;
      host.remove();
      // Defer until navigation has removed the previous page, if applicable.
      queueMicrotask(() => { if (previousFocus?.isConnected && !previousFocus.closest('[inert]') && !document.querySelector('[aria-modal="true"]')) previousFocus.focus(); });
    };
  }, [host]);
  useEffect(() => {
    if (!busy) return;
    const preventUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', preventUnload);
    return () => window.removeEventListener('beforeunload', preventUnload);
  }, [busy]);
  return createPortal(<div className="action-modal-backdrop"><section ref={dialog} tabIndex={-1} className="action-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} aria-busy={busy}>
    <header className="action-modal-header"><div><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</div><button type="button" className="action-modal-close" aria-label={closeLabel || t('bookings.modal.closeDialog')} onClick={onClose} disabled={busy}>×</button></header>
    <div className="action-modal-body">{children}</div><footer className="action-modal-footer">{footer}</footer>
  </section></div>, host);
}
