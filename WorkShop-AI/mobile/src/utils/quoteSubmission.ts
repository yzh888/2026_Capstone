import { TranslatableError } from './errors';

// Local to the quote flow. The public API client still owns auth refresh and HTTP errors.
export function createQuoteSubmission<P extends object, F, R extends { id: string }>(
  create: (payload: P) => Promise<{ serviceRequest: R }>,
  upload: (id: string, file: F) => Promise<unknown>,
  fileKey: (file: F) => unknown = file => file,
) {
  let busy = false;
  let snapshot: { payload: P; files: F[]; content: string } | null = null;
  let created: R | null = null;
  let uploaded = 0;
  let locked = false;
  let retryAt = 0;
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16);
  });
  return {
    get busy() { return busy; },
    get locked() { return locked; },
    get createdId() { return created?.id; },
    get uploadedCount() { return uploaded; },
    // Only definitive rejection allows editing. An uncertain result must be replayed unchanged.
    edit() { return !locked && !busy; },
    async submit(build: () => P, files: F[]): Promise<R | undefined> {
      if (busy) return;
      if (Date.now() < retryAt) throw new TranslatableError('requests.createSheet.cooldownActive');
      busy = true;
      try {
        if (!locked) {
          const payload = build();
          const content = JSON.stringify(payload);
          if (!snapshot || snapshot.content !== content || snapshot.files.length !== files.length || snapshot.files.some((file, index) => fileKey(file) !== fileKey(files[index]))) snapshot = { payload: { ...payload, submissionId: uuid() }, files: [...files], content };
        }
        if (!snapshot) throw new TranslatableError('requests.createSheet.noSavedSubmission');
        locked = true;
        if (!created) created = (await create(snapshot.payload)).serviceRequest;
        while (uploaded < snapshot.files.length) {
          await upload(created.id, snapshot.files[uploaded]);
          uploaded++;
        }
        return created;
      } catch (error) {
        const api = error as { status?: number | null; retryAfterMs?: number };
        if (!created && api.status && api.status >= 400 && api.status < 500 && api.status !== 408 && api.status !== 409) locked = false;
        if (api.status === 429) retryAt = Date.now() + Math.max(1000, api.retryAfterMs || 60_000);
        throw error;
      } finally { busy = false; }
    },
  };
}
