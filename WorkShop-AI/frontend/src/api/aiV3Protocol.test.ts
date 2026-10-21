import { describe, expect, it } from 'vitest';
import { parseAiConversation, parseConversationPage, AiV3ProtocolError } from './aiV3Protocol';
import { parseAiConversation as mobileCreate, parseConversationPage as mobilePage } from '../../../mobile/src/api/aiV3Protocol';
import { conversation, page } from '../test/aiFixtures';
for (const [name, create, read] of [['Web', parseAiConversation, parseConversationPage], ['Mobile', mobileCreate, mobilePage]] as const) {
  describe(`${name} response boundary`, () => {
    it('accepts current envelopes without changing their facts', () => {
      expect(create({ data: conversation })).toEqual(conversation); expect(read({ data: page() })).toEqual(page());
    });
    it('rejects unexpected internal fields and invalid sequence numbers', () => {
      expect(() => create({ data: { ...conversation, internal_reasoning: 'private' } })).toThrow();
      const value = page(); value.messages[0] = { ...value.messages[0], sequence_no: '1.5' }; expect(() => read({ data: value })).toThrow();
    });
  });
}
it('gives protocol errors a safe message', () => expect(new AiV3ProtocolError('read').message).not.toContain('stack'));
