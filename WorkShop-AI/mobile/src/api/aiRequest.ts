/** A lost connection must not leave the composer locked indefinitely. Aborting never implies rollback. */
export async function aiRequest<T>(signal: AbortSignal | undefined, action: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(cancel, 60_000);
  try { return await action(controller.signal); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
