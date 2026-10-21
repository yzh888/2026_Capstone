import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiRequest } from './aiRequest';
import { aiRequest as mobileRequest } from '../../../mobile/src/api/aiRequest';
afterEach(() => vi.useRealTimers());
for (const [name, request] of [['Web', aiRequest], ['Mobile', mobileRequest]] as const) {
  describe(`${name} AI connection bounds`, () => {
    it('bounds a hanging connection without retrying the request', async () => {
      vi.useFakeTimers();
      const action = vi.fn((signal: AbortSignal) => new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Connection interrupted')))));
      const pending = request(undefined, action);
      const assertion = expect(pending).rejects.toThrow('Connection interrupted');
      await vi.advanceTimersByTimeAsync(60_000); await assertion;
      expect(action).toHaveBeenCalledTimes(1);
    });
    it('propagates caller cancellation and cleans up a completed request timer', async () => {
      vi.useFakeTimers(); const controller = new AbortController();
      await request(controller.signal, async signal => { expect(signal.aborted).toBe(false); return 'saved'; });
      expect(vi.getTimerCount()).toBe(0); controller.abort();
      await request(controller.signal, async signal => expect(signal.aborted).toBe(true));
    });
  });
}
