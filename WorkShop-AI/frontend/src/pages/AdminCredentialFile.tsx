import { useEffect, useRef, useState } from 'react';
import { adminCredentialsApi, credentialFilename, type AdminCredential } from '../api/adminCredentials';
import { ApiError } from '../api/client';
import { Modal } from '../components/Modal';

function fileError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'The credential file is missing or no longer available.';
    if (error.status === 403) return 'You do not have permission to access this file.';
    if (error.status === 401) return 'Your session has expired. Please sign in again.';
    if (error.status === 429) return 'Too many requests. Wait for the cooldown before trying again.';
  }
  return 'Unable to load this file. Check your connection and try again.';
}

export function AdminCredentialFile({ providerId, credential }: { providerId: string; credential: Pick<AdminCredential, 'id' | 'credentialName' | 'credentialTypeCode' | 'originalFilename'> }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!open && restoreFocus.current) { restoreFocus.current = false; trigger.current?.focus(); }
  }, [open]);
  const [file, setFile] = useState<{ url: string; name: string; type: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | null>(null);
  const load = () => {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current;
    setLoading(true); setError('');
    void adminCredentialsApi.file(providerId, credential.id, current.signal).then(result => {
      if (current.signal.aborted) return;
      const url = URL.createObjectURL(result.blob); objectUrl.current = url;
      setFile({ url, name: credentialFilename(result.disposition, credential.originalFilename || `credential-${credential.id}`), type: result.blob.type.split(';')[0].toLowerCase() });
    }).catch(caught => { if (!current.signal.aborted) setError(fileError(caught)); })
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
  return <><button ref={trigger} type="button" className="admin-secondary-action" disabled={open} onClick={() => { if (controller.current || open) return; setOpen(true); load(); }}>View material<span className="sr-only"> for {credential.credentialName || credential.credentialTypeCode}</span></button>{open && <Modal title="Credential material" description={credential.credentialName || credential.credentialTypeCode} onClose={close} footer={<>
    {file && <a className="admin-primary-action" href={file.url} download={file.name}>Download {file.name}</a>}
    <button type="button" className="admin-secondary-action" onClick={close}>Close material</button>
  </>}>
    {loading && <p role="status">Loading protected material…</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={load}>Retry file</button></div>}
    {file && <div className="admin-material-preview"><p>{file.name}</p>
      {['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) ? <img src={file.url} alt={`Credential material: ${credential.credentialName || credential.credentialTypeCode}`} /> : file.type === 'application/pdf' ? <object data={file.url} type="application/pdf" aria-label="Credential PDF preview" tabIndex={-1}><p>Preview unavailable. Use Download to view this PDF.</p></object> : <p>Preview is unavailable for this file type. Download it to view.</p>}
    </div>}
  </Modal>}</>;
}
