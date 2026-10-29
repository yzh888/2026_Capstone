import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { adminCredentialsApi, credentialFilename, type AdminCredential } from '../api/adminCredentials';
import { ApiError } from '../api/client';
import { Modal } from '../components/Modal';

function fileError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return i18n.t('admin.credentialFile.missing');
    if (error.status === 403) return i18n.t('admin.credentialFile.forbidden');
    if (error.status === 401) return i18n.t('admin.credentialFile.expired');
    if (error.status === 429) return i18n.t('admin.credentialFile.rateLimited');
  }
  return 'Unable to load this file. Check your connection and try again.';
}

export function AdminCredentialFile({ providerId, credential }: { providerId: string; credential: Pick<AdminCredential, 'id' | 'credentialName' | 'credentialTypeCode' | 'originalFilename'> }) {
  const { t } = useTranslation();
  const credentialName = credential.credentialName || credential.credentialTypeCode;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!open && restoreFocus.current) { restoreFocus.current = false; trigger.current?.focus(); }
  }, [open]);
  const [file, setFile] = useState<{ url: string; name: string; type: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | null>(null);
  const load = () => {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current;
    setLoading(true); setError(null);
    void adminCredentialsApi.file(providerId, credential.id, current.signal).then(result => {
      if (current.signal.aborted) return;
      const url = URL.createObjectURL(result.blob); objectUrl.current = url;
      setFile({ url, name: credentialFilename(result.disposition, credential.originalFilename || `credential-${credential.id}`), type: result.blob.type.split(';')[0].toLowerCase() });
    }).catch(caught => { if (!current.signal.aborted) setError(caught); })
      .finally(() => { if (!current.signal.aborted) { controller.current = null; setLoading(false); } });
  };
  const close = () => {
    controller.current?.abort(); controller.current = null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null; restoreFocus.current = true; setFile(null); setOpen(false);
  };
  useEffect(() => () => {
    controller.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);
  return <><button ref={trigger} type="button" className="admin-secondary-action" disabled={open} onClick={() => { if (controller.current || open) return; setOpen(true); load(); }}>{t('admin.credentialFile.view')}<span className="sr-only">{` ${t('admin.credentialFile.viewFor', { name: credentialName })}`}</span></button>{open && <Modal title={t('admin.credentialFile.title')} description={credentialName} onClose={close} footer={<>
    {file && <a className="admin-primary-action" href={file.url} download={file.name}>{t('admin.credentialFile.download', { name: file.name })}</a>}
    <button type="button" className="admin-secondary-action" onClick={close}>{t('admin.credentialFile.close')}</button>
  </>}>
    {loading && <p role="status">{t('admin.credentialFile.loading')}</p>}
    {error != null && <div role="alert"><p>{fileError(error)}</p><button type="button" onClick={load}>{t('admin.credentialFile.retry')}</button></div>}
    {file && <div className="admin-material-preview"><p>{file.name}</p>
      {['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) ? <img src={file.url} alt={t('admin.credentialFile.imageAlt', { name: credentialName })} /> : file.type === 'application/pdf' ? <object data={file.url} type="application/pdf" aria-label={t('admin.credentialFile.pdfLabel')} tabIndex={-1}><p>{t('admin.credentialFile.pdfUnavailable')}</p></object> : <p>{t('admin.credentialFile.typeUnavailable')}</p>}
    </div>}
  </Modal>}</>;
}
