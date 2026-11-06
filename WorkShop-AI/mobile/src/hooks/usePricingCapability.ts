import { useCallback, useEffect, useState } from 'react';
import { aiV3Api } from '../api/aiV3';
import { useAuth } from '../context/AuthContext';
import type { PricingCapability, PricingCapabilityResult } from '../types/aiV3';

export type PricingCapabilityState =
  | { status: 'loading'; capability: null }
  | PricingCapabilityResult
  | { status: 'request_failed'; capability: null };

export function usePricingCapability() {
  const { user } = useAuth();
  const owner = user?.id;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ owner: string; value: PricingCapabilityState } | null>(null);
  useEffect(() => {
    setState(null);
    if (!owner) return;
    const controller = new AbortController();
    const activeOwner = owner;
    void aiV3Api.pricingCapabilities(controller.signal)
      .then(value => { if (!controller.signal.aborted) setState({ owner: activeOwner, value }); })
      .catch(() => { if (!controller.signal.aborted) setState({ owner: activeOwner, value: { status: 'request_failed', capability: null } }); });
    return () => controller.abort();
  }, [attempt, owner]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const value: PricingCapabilityState = state && state.owner === owner ? state.value : { status: 'loading', capability: null };
  return { ...value, retry } as PricingCapabilityState & { capability: PricingCapability | null; retry: () => void };
}
