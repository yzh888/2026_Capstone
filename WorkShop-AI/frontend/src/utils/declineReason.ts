import i18n from '../i18n';
import type { DeclineReasonCode, ServiceRequest } from '../types/api';

export const DECLINE_REASONS = ['unavailableTime', 'serviceArea', 'serviceScope', 'agreement', 'other'] as const;
export type DeclineReason = typeof DECLINE_REASONS[number];

const REASON_CODES: Record<DeclineReason, DeclineReasonCode> = {
  unavailableTime: 'unavailable_time',
  serviceArea: 'service_area',
  serviceScope: 'service_scope',
  agreement: 'agreement',
  other: 'other',
};

const reasonKey = (reason: DeclineReason) => `requests.providerDetail.declineReasons.${reason}` as const;

// The reason code identifies a preset. The note keeps the English wording so
// older clients, which only read the note, still show a sensible reason.
export function declinePayload(reason: DeclineReason | '', otherNote: string) {
  if (!reason) return { status: 'declined' as const };
  if (reason === 'other') {
    const note = otherNote.trim();
    return { status: 'declined' as const, reason: REASON_CODES.other, ...(note ? { note } : {}) };
  }
  return { status: 'declined' as const, reason: REASON_CODES[reason], note: i18n.getFixedT('en')(reasonKey(reason)) };
}

// Only an explicit preset code is translated. Notes without a code (older
// records and note-only clients) and Other notes are shown exactly as stored.
export function declineNoteText(request: Pick<ServiceRequest, 'providerResponseReason' | 'providerResponseNote'>) {
  const code = request.providerResponseReason;
  const preset = code && code !== 'other' ? DECLINE_REASONS.find((reason) => REASON_CODES[reason] === code) : undefined;
  return preset ? i18n.t(reasonKey(preset)) : request.providerResponseNote ?? null;
}
