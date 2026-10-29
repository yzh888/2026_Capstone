import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AiConversationHistory } from './AiConversationHistory';
import { grounded, page } from '../../test/aiV3Fixtures';
import type { AiConversationController } from '../../hooks/useAiConversation';

afterEach(() => { cleanup(); vi.useRealTimers(); });
it.each(['pending', 'unconfirmed', 'missing', 'superseded', 'revisionMismatch', 'expired', 'current'])('latest card authority gate: %s', mode => {
  const response = grounded();
  const saved = page(response);
  Object.assign(saved.task_state.metadata, { location_authority: { status: mode === 'pending' ? 'pending' : mode === 'unconfirmed' ? 'unconfirmed' : 'active', revision: mode === 'superseded' ? 2 : 1 } });
  if (mode === 'missing') delete saved.task_state.metadata.location_authority;
  if (mode === 'revisionMismatch') { saved.state_revision = 8; saved.task_state.metadata.revision = 8; }
  if (mode === 'expired' && response.status === 'recommendations') response.recommendations[0].expires_at = new Date(Date.now() - 1).toISOString();
  Object.assign(response.metadata, { location_authority: { status: 'active', revision: 1 } });
  const controller = { conversation: saved, messages: saved.messages, turn: null, phase: 'idle', freshness: 'confirmed',
    canSend: true, canRetry: false, recoveryAvailable: false, notice: null } as unknown as AiConversationController;
  const details = vi.fn();
  render(<AiConversationHistory controller={controller} onDetails={details} onAnswer={vi.fn()} browseAction={<></>} />);
  const button = screen.getByRole('button', { name: 'View current service' });
  if (mode === 'current') expect(button).toBeEnabled(); else expect(button).toBeDisabled();
  fireEvent.click(button); expect(details).toHaveBeenCalledTimes(mode === 'current' ? 1 : 0);
});
it('expires a latest card without waiting for another server message', () => {
  vi.useFakeTimers();
  const response = grounded();
  if (response.status !== 'recommendations') throw Error('Fixture');
  vi.setSystemTime(Date.parse(response.recommendations[0].expires_at) - 10);
  const saved = page(response);
  const controller = { conversation: saved, messages: saved.messages, turn: null, phase: 'idle', freshness: 'confirmed',
    canSend: true, canRetry: false, recoveryAvailable: false, notice: null } as unknown as AiConversationController;
  render(<AiConversationHistory controller={controller} onDetails={vi.fn()} onAnswer={vi.fn()} browseAction={<></>} />);
  expect(screen.getByRole('button', { name: 'View current service' })).toBeEnabled();
  act(() => vi.advanceTimersByTime(20));
  expect(screen.getByRole('button', { name: 'View current service' })).toBeDisabled();
});
