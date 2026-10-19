import type { AiConversation, PublicResponse } from '../types/aiV3';
import { useEffect, useState } from 'react';

// Saved server status is authority; form drafts and historical card order are not.
export function canUseAiRecommendation(conversation: AiConversation | null | undefined,
  response: PublicResponse | null | undefined, now = Date.now()): boolean {
  if (!conversation || response?.status !== 'recommendations') return false;
  const current = conversation.task_state.metadata.location_authority;
  const grounded = response.metadata.location_authority;
  return current?.status === 'active' && grounded?.status === 'active'
    && current.revision === grounded.revision && response.task_revision === conversation.state_revision
    && conversation.task_state.metadata.field_status.location_ref === 'user_confirmed'
    && Boolean(conversation.task_state.location_ref && conversation.task_state.metadata.location?.ref === conversation.task_state.location_ref)
    && response.recommendations.length > 0 && response.recommendations.every(card => Date.parse(card.expires_at) > now);
}

export function useRecommendationExpiry(response: PublicResponse | null | undefined) {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (response?.status !== 'recommendations') return;
    const expiry = Math.min(...response.recommendations.map(card => Date.parse(card.expires_at)));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    const timer = setTimeout(() => refresh(n => n + 1), Math.min(2147483647, expiry - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [response]);
}
