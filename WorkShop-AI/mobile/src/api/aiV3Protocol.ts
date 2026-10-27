import type { AiConversation, ConversationPage, PublicResponse, TurnResult } from '../types/aiV3';
import { TranslatableError } from '../utils/errors';

type Operation = 'create' | 'read' | 'submit' | 'public_response';
export class AiV3ProtocolError extends TranslatableError {
  constructor(public readonly operation: Operation) {
    super('assistant.errors.protocol');
    this.name = 'AiV3ProtocolError';
  }
}

// Mirrors the current backend public/task schemas. Validators inspect values;
// they never manufacture defaults, strip facts, reorder cards or retain payloads.
function check(condition: unknown): asserts condition { if (!condition) throw new Error('Invalid V3 DTO.'); }
function object(value: unknown, keys: readonly string[], optional: readonly string[] = []) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
  const record = value as Record<string, unknown>;
  check(keys.every(key => Object.hasOwn(record, key)) && Object.keys(record).every(key => keys.includes(key) || optional.includes(key)));
  return record;
}
function text(value: unknown, max = 6000, min = 0) {
  check(typeof value === 'string'); check(value.length >= min && value.length <= max); return value;
}
function number(value: unknown, min = 0, max = Infinity) { check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max); }
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) { number(value, min, max); check(Number.isSafeInteger(value)); }
function oneOf(value: unknown, values: readonly unknown[]) { check(values.includes(value)); }
function boolean(value: unknown) { check(typeof value === 'boolean'); }
function nullable(value: unknown, validate: (value: unknown) => void) { if (value !== null) validate(value); }
function array(value: unknown, validate: (value: unknown) => void, max: number, min = 0) {
  check(Array.isArray(value)); check(value.length >= min && value.length <= max); value.forEach(validate); return value;
}
function unique(values: unknown[]) { check(new Set(values).size === values.length); }
const UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;
function uuid(value: unknown) { check(UUID.test(text(value, 36, 36))); }
function timestamp(value: unknown) {
  const stamp = text(value, Infinity, 1);
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(stamp);
  check(match && Number.isFinite(Date.parse(stamp)));
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  check(month >= 1 && month <= 12 && day >= 1 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]);
}
function timezone(value: unknown) {
  const zone = text(value, 64, 1); check(zone === 'UTC' || zone.includes('/'));
  new Intl.DateTimeFormat('en', { timeZone: zone }).format();
}
function currency(value: unknown) { check(/^[A-Z]{3}$/.test(text(value, 3, 3))); }
function country(value: unknown) { check(/^[A-Z]{2}$/.test(text(value, 2, 2))); }
const fields = ['problem_description', 'category_ids', 'location_ref', 'budget_min_minor', 'budget_max_minor', 'currency', 'starts_at', 'ends_at', 'timezone', 'urgency', 'needs', 'require_schedule_overlap', 'verified_only'] as const;
const statuses = ['processing', 'completed', 'failed', 'interrupted'];
const precision = ['user_point', 'area_centre'];
const caveatCodes = ['reference_price_only', 'quote_required', 'availability_not_reserved', 'availability_unknown', 'approximate_location', 'distance_to_area_centre', 'capability_provider_reported', 'no_reviews', 'incomplete_candidate_set', 'facts_changed'];
const questionFields: Record<string, readonly string[]> = {
  'What type of local service do you need?': ['category_ids'],
  'Is the leak coming from a tap or from the drain?': ['category_ids', 'problem_description'],
  'What part of the electrical installation needs attention?': ['category_ids', 'problem_description'],
  'What needs cleaning, and how large is the area?': ['category_ids', 'problem_description'],
  'Which city or district is this service needed in?': ['location_ref'],
  'Which city or district is the leaking sink in?': ['location_ref'],
  'Which of the locations you mentioned should I use?': ['location_ref'],
  'What would you like repaired or changed?': ['problem_description', 'category_ids'],
  'What budget range would you like to use?': ['budget_min_minor', 'budget_max_minor', 'currency'],
  'Which currency is your budget in?': ['currency'],
  'What date and time interval do you want to use?': ['starts_at', 'ends_at'],
  'Which timezone should I use for that interval?': ['timezone'],
  'How urgent is the work?': ['urgency'],
  'Are there any specific requirements for the work?': ['needs'],
  'What specific requirements do you have?': ['needs'],
  'Do you want only verified providers?': ['verified_only'],
  'Is published schedule overlap a requirement?': ['require_schedule_overlap'],
  'Would you like to adjust your service requirements or location?': ['category_ids', 'location_ref', 'needs'],
};
/** Stable translation keys for the closed clarification questions; the question text itself stays the protocol value. */
export const clarificationQuestionKeys: Readonly<Record<string, string>> = {
  'What type of local service do you need?': 'serviceType',
  'Is the leak coming from a tap or from the drain?': 'leakSource',
  'What part of the electrical installation needs attention?': 'electricalPart',
  'What needs cleaning, and how large is the area?': 'cleaningScope',
  'Which city or district is this service needed in?': 'location',
  'Which city or district is the leaking sink in?': 'sinkLocation',
  'Which of the locations you mentioned should I use?': 'whichLocation',
  'What would you like repaired or changed?': 'repairScope',
  'What budget range would you like to use?': 'budgetRange',
  'Which currency is your budget in?': 'budgetCurrency',
  'What date and time interval do you want to use?': 'interval',
  'Which timezone should I use for that interval?': 'intervalTimezone',
  'How urgent is the work?': 'urgency',
  'Are there any specific requirements for the work?': 'hasRequirements',
  'What specific requirements do you have?': 'requirements',
  'Do you want only verified providers?': 'verifiedOnly',
  'Is published schedule overlap a requirement?': 'scheduleOverlap',
  'Would you like to adjust your service requirements or location?': 'adjustSearch',
};
export const clarificationOptionKeys: Readonly<Record<string, string>> = {
  Tap: 'tap', Drain: 'drain', 'Not sure': 'notSure', Low: 'low', Normal: 'normal', High: 'high', Yes: 'yes', No: 'no',
};
/** The fixed English reply each status carries; other text is shown as sent. */
export const replyMessages: Readonly<Record<string, string>> = {
  clarification: 'Please answer the task question to continue.',
  out_of_scope: 'I can help with local service requests in Türkiye.',
  unavailable: 'AI assistance is unavailable. You can use manual search.',
  recommendations: 'Grounded provider options for your task. Reference prices require a quote.',
  no_match: 'No eligible match was found under the current confirmed constraints.',
};
function taskState(value: unknown) {
  const t = object(value, [...fields, 'source_refs', 'metadata']);
  nullable(t.problem_description, value => { const s = text(value, 2000, 1); check(s.trim() === s); });
  unique(array(t.category_ids, uuid, 6)); nullable(t.location_ref, v => text(v, 160, 1));
  nullable(t.budget_min_minor, integer); nullable(t.budget_max_minor, integer); nullable(t.currency, currency);
  nullable(t.starts_at, timestamp); nullable(t.ends_at, timestamp); nullable(t.timezone, timezone);
  nullable(t.urgency, v => oneOf(v, ['low', 'normal', 'high']));
  const needs = array(t.needs, v => { const n = object(v, ['id', 'description', 'importance']); text(n.id, 80, 1); const s = text(n.description, 500, 1); check(s.trim() === s); oneOf(n.importance, ['hard', 'preference']); }, 12);
  unique(needs.map(n => (n as Record<string, unknown>).id)); boolean(t.require_schedule_overlap); boolean(t.verified_only);
  array(t.source_refs, v => { const r = object(v, ['field', 'message_id', 'quote']); oneOf(r.field, fields); uuid(r.message_id); text(r.quote, 2000, 1); }, 40);
  const m = object(t.metadata, ['schema_version', 'revision', 'locale', 'field_status', 'location', 'pending_clarification']);
  oneOf(m.schema_version, ['ai-v3-task-v1']); integer(m.revision); nullable(m.locale, v => text(v, 35, 2));
  const confirmed = object(m.field_status, fields); fields.forEach(f => oneOf(confirmed[f], ['unknown', 'inferred', 'user_confirmed']));
  nullable(m.location, v => {
    const l = object(v, ['ref', 'source', 'precision', 'source_id', 'latitude', 'longitude', 'country_code', 'city', 'district']);
    text(l.ref, 160, 1); oneOf(l.source, ['user_selected_coordinates', 'database_location']); oneOf(l.precision, precision); nullable(l.source_id, uuid);
    number(l.latitude, -90, 90); number(l.longitude, -180, 180); nullable(l.country_code, country); nullable(l.city, v => text(v, 120, 1)); nullable(l.district, v => text(v, 120, 1));
    check(l.ref === t.location_ref);
  });
  check((t.location_ref === null) === (m.location === null));
  nullable(m.pending_clarification, v => { const c = object(v, ['assistant_message_id', 'missing_fields', 'question']); uuid(c.assistant_message_id); array(c.missing_fields, f => oneOf(f, fields), fields.length); text(c.question, 500, 1); });
  check((t.starts_at === null) === (t.ends_at === null));
  if (t.starts_at !== null) check(Date.parse(t.ends_at as string) > Date.parse(t.starts_at as string));
  if (t.budget_min_minor !== null && t.budget_max_minor !== null) check((t.budget_min_minor as number) <= (t.budget_max_minor as number));
}
function caveat(value: unknown) { const c = object(value, ['code', 'message']); oneOf(c.code, caveatCodes); text(c.message, 500); }
function rationale(value: unknown) {
  const r = object(value, ['need_id', 'relation', 'evidence_ids', 'text'], ['facts', 'need_description']);
  text(r.need_id, 80, 1); oneOf(r.relation, ['supports_need', 'possible_fit', 'tradeoff', 'insufficient_evidence']); array(r.evidence_ids, uuid, 8, 1); text(r.text);
  if (Object.hasOwn(r, 'facts')) array(r.facts, v => { const f = object(v, ['path', 'value']); text(f.path, 80, 1); text(f.value, 500); }, 8, 1);
  if (Object.hasOwn(r, 'need_description')) text(r.need_description, 500, 1);
}
function card(value: unknown) {
  const c = object(value, ['provider_id', 'service_id', 'rank', 'business_name', 'experience_years', 'verification_status', 'rating', 'service', 'coverage', 'availability', 'rationales', 'caveats', 'evidence_ids', 'observed_at', 'expires_at']);
  uuid(c.provider_id); uuid(c.service_id); integer(c.rank, 1, 5); text(c.business_name); integer(c.experience_years, 0, 100); oneOf(c.verification_status, ['unverified', 'pending', 'verified']);
  const r = object(c.rating, ['average', 'count', 'label']); nullable(r.average, v => number(v, 0, 5)); integer(r.count); oneOf(r.label, ['No ratings yet', 'Aggregate listing rating']);
  const s = object(c.service, ['title', 'category', 'reference_price']); text(s.title);
  const category = object(s.category, ['id', 'name', 'slug']); uuid(category.id); text(category.name); text(category.slug);
  const price = object(s.reference_price, ['minor', 'currency', 'semantics']); check(/^\d+$/.test(text(price.minor, 19, 1))); currency(price.currency); oneOf(price.semantics, ['reference']);
  const area = object(c.coverage, ['city', 'district', 'country_code', 'distance_km', 'radius_km', 'coverage', 'distance_basis', 'location_precision']);
  text(area.city); nullable(area.district, v => text(v)); country(area.country_code); number(area.distance_km); number(area.radius_km, Number.MIN_VALUE); oneOf(area.coverage, [true]); oneOf(area.distance_basis, ['service_area_centre']); oneOf(area.location_precision, precision);
  nullable(c.availability, v => { const a = object(v, ['starts_at', 'ends_at', 'timezone', 'published_overlap_minutes', 'free_overlap_minutes', 'status', 'reservation_guaranteed']); timestamp(a.starts_at); timestamp(a.ends_at); timezone(a.timezone); integer(a.published_overlap_minutes); integer(a.free_overlap_minutes); oneOf(a.status, ['published_overlap', 'no_overlap', 'unknown']); oneOf(a.reservation_guaranteed, [false]); });
  array(c.rationales, rationale, 5, 1);
  array(c.caveats, caveat, 10); array(c.evidence_ids, uuid, 160); timestamp(c.observed_at); timestamp(c.expires_at);
}
function publicResponse(value: unknown) {
  check(value !== null && typeof value === 'object');
  const status = (value as Record<string, unknown>).status;
  const grounded = status === 'recommendations' || status === 'no_match';
  const r = object(value, grounded ? ['status', 'clarification', 'recommendations', 'message', 'next_action', 'task_revision', 'coverage', 'caveats', 'metadata'] : ['status', 'clarification', 'message', 'next_action', 'task_revision', 'metadata']);
  integer(r.task_revision); const m = object(r.metadata, ['prompt_version', 'schema_version']); nullable(m.prompt_version, v => text(v, 80));
  if (grounded) {
    check(r.clarification === null); oneOf(m.schema_version, ['ai-v3-phase4-decision-v1']);
    oneOf(r.message, ['Grounded provider options for your task. Reference prices require a quote.', 'No eligible match was found under the current confirmed constraints.']);
    const cards = array(r.recommendations, card, 5); check((status === 'recommendations') === Boolean(cards.length));
    oneOf(r.next_action, [status === 'recommendations' ? 'contact_provider' : 'manual_search']);
    const pairs = cards.map((v, i) => { const c = v as Record<string, unknown>; check(c.rank === i + 1); return `${c.provider_id}:${c.service_id}`; }); unique(pairs);
    const coverage = object(r.coverage, ['basis', 'search_complete']); oneOf(coverage.basis, ['eligible_database_subset']); boolean(coverage.search_complete); array(r.caveats, caveat, 10);
  } else {
    oneOf(status, ['clarification', 'out_of_scope', 'unavailable']); oneOf(m.schema_version, ['ai-v3-phase3-decision-v1']);
    oneOf(r.message, ['Please answer the task question to continue.', 'I can help with local service requests in Türkiye.', 'AI assistance is unavailable. You can use manual search.']);
    oneOf(r.next_action, [status === 'clarification' ? 'answer_clarification' : 'manual_search']);
    if (status !== 'clarification') check(r.clarification === null);
    else {
      const c = object(r.clarification, ['question', 'missing_fields', 'options']); oneOf(c.question, Object.keys(questionFields));
      unique(array(c.missing_fields, f => oneOf(f, questionFields[c.question as string]), 3, 1));
      unique(array(c.options, o => oneOf(o, Object.keys(clarificationOptionKeys)), 4));
    }
  }
}
const conversationKeys = ['id', 'state_revision', 'task_state', 'created_at', 'updated_at'];
function conversation(value: unknown, page = false) {
  const c = object(value, page ? [...conversationKeys, 'messages', 'next_cursor'] : conversationKeys);
  uuid(c.id); integer(c.state_revision); taskState(c.task_state); timestamp(c.created_at); timestamp(c.updated_at); return c;
}
function message(value: unknown) {
  const m = object(value, ['id', 'turn_id', 'sequence_no', 'role', 'text', 'response', 'status', 'error_code', 'created_at', 'finished_at']);
  uuid(m.id); uuid(m.turn_id); check(/^[1-9]\d*$/.test(text(m.sequence_no, 19, 1)) && BigInt(m.sequence_no as string) <= 9223372036854775807n);
  oneOf(m.role, ['user', 'assistant']); nullable(m.text, v => text(v, Infinity)); nullable(m.response, publicResponse); nullable(m.status, v => oneOf(v, statuses)); nullable(m.error_code, v => text(v, 80)); timestamp(m.created_at); nullable(m.finished_at, timestamp);
  if (m.role === 'user') { check(m.turn_id === m.id && m.response === null); oneOf(m.status, statuses); }
  else check(m.status === null && m.error_code === null);
}
function page(value: unknown) { const c = conversation(value, true); array(c.messages, message, 100); nullable(c.next_cursor, v => check(/^[1-9]\d{0,5}$/.test(text(v, 6, 1)))); }
function turn(value: unknown) { const t = object(value, ['conversation_id', 'turn_id', 'status', 'error_code', 'response']); uuid(t.conversation_id); uuid(t.turn_id); oneOf(t.status, statuses); nullable(t.error_code, v => text(v, 80)); nullable(t.response, publicResponse); }

function parse<T>(value: unknown, operation: Operation, validate: (value: unknown) => void): T {
  try { validate(value); return value as T; } catch { throw new AiV3ProtocolError(operation); }
}
function envelope<T>(value: unknown, operation: Operation, validate: (value: unknown) => void): T {
  const body = parse<Record<string, unknown>>(value, operation, v => object(v, ['data']));
  return parse<T>(body.data, operation, validate);
}
export const parseAiConversation = (value: unknown) => envelope<AiConversation>(value, 'create', conversation);
export const parseConversationPage = (value: unknown) => envelope<ConversationPage>(value, 'read', page);
export const parseTurnResult = (value: unknown) => envelope<TurnResult>(value, 'submit', turn);
export const parsePublicResponse = (value: unknown) => parse<PublicResponse>(value, 'public_response', publicResponse);
