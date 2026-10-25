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
    if (response?.status !== 'recommendations'&&response?.status!=='pricing_analysis') return;
    const expiry = response.status==='pricing_analysis'?Date.parse(response.pricing.expires_at)
      :Math.min(...response.recommendations.map(card => Date.parse(card.expires_at)));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    const timer = setTimeout(() => refresh(n => n + 1), Math.min(2147483647, expiry - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [response]);
}

export function canUsePricingContext(conversation:AiConversation|null|undefined,response:PublicResponse|null|undefined):boolean {
  if(!conversation||response?.status!=='pricing_analysis')return false;
  const current=conversation.task_state.metadata.location_authority;
  return current?.status==='active'&&response.metadata.location_authority.status==='active'
    &&current.revision===response.metadata.location_authority.revision
    &&response.task_revision===conversation.state_revision&&Date.parse(response.pricing.expires_at)>Date.now();
}

// Choosing a registered package requests a NEW analysis; it does not reuse the
// expired observation. Keep authority/context checks, but not its price TTL.
export function canSelectPricingPackage(conversation:AiConversation|null|undefined,response:PublicResponse|null|undefined):boolean {
  if (!conversation || response?.status !== 'pricing_analysis' || response.scope_choice?.status !== 'required') return false;
  const state = conversation.task_state, current = state.metadata.location_authority;
  const categories = (response.pricing.context as {categories:{id:string}[]}).categories;
  return current?.status === 'active' && response.metadata.location_authority.status === 'active'
    && current.revision === response.metadata.location_authority.revision && response.task_revision === conversation.state_revision
    && state.metadata.field_status.location_ref === 'user_confirmed'
    && Boolean(state.location_ref && state.metadata.location?.ref === state.location_ref)
    && categories.length === state.category_ids.length && categories.every(c => state.category_ids.includes(c.id));
}
