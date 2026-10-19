import { describe, expect, it } from 'vitest';
import { canUseAiRecommendation } from './locationAuthority';
import { conversation, grounded, page } from '../test/aiV3Fixtures';
import { parseAiConversation, parsePublicResponse } from '../api/aiV3Protocol';
import type { AiConversation, GroundedResponse } from '../types/aiV3';
describe('public location authority and recommendation admission', () => {
  const response = (): GroundedResponse => {
    const value = grounded(); if (value.status !== 'recommendations' && value.status !== 'no_match') throw Error('Fixture');
    return { ...value, metadata: { ...value.metadata, location_authority: { status: 'active', revision: 1 } } };
  };
  const current = (): AiConversation => ({ ...page(), task_state: { ...page().task_state, metadata: { ...page().task_state.metadata,
    location_authority: { status: 'active', revision: 1 } } } });
  it('admits a current grounded response only under matching active saved authority', () => {
    expect(canUseAiRecommendation(current(), response())).toBe(true);
    expect(parseAiConversation({ data: { ...conversation, state_revision: 7, task_state: current().task_state } })).toBeDefined();
    expect(parsePublicResponse(response())).toBeDefined();
  });
  it.each(['pending', 'unconfirmed'] as const)('disables even the latest card for %s authority', status => {
    const c = current(); c.task_state.metadata.location_authority!.status = status;
    expect(canUseAiRecommendation(c, response())).toBe(false);
  });
  it('rejects a superseded authority epoch and task revision', () => {
    const c = current(); c.task_state.metadata.location_authority!.revision = 2;
    expect(canUseAiRecommendation(c, response())).toBe(false);
    c.task_state.metadata.location_authority!.revision = 1; c.state_revision += 1;
    expect(canUseAiRecommendation(c, response())).toBe(false);
    expect(() => parseAiConversation({ data: { ...conversation, state_revision: c.state_revision, task_state: c.task_state } })).toThrow();
  });
  it('reads legacy metadata absence without granting authority', () => {
    expect(parseAiConversation({ data: conversation })).toBeDefined();
    const c = current(); delete (c.task_state.metadata as Record<string, unknown>).location_authority;
    expect(canUseAiRecommendation(c, response())).toBe(false);
    const legacy = response(); delete legacy.metadata.location_authority;
    expect(parsePublicResponse(legacy)).toBeDefined();
    expect(canUseAiRecommendation(current(), legacy)).toBe(false);
  });
  it.each([{ status: 'active', revision: -1 }, { status: 'active', revision: 0 }, { status: 'pending', revision: 1, active_ref: 'forged' },
    { status: 'active' }, { status: 'unknown', revision: 1 }])('rejects malformed/internal authority metadata %j', authority => {
    const r = response(); (r.metadata as Record<string, unknown>).location_authority = authority;
    expect(() => parsePublicResponse(r)).toThrow();
  });
});
