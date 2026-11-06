const { normalizePlaceLabel, explicitPlaceLabels } = require('./location.service');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { requestHash } = require('../orchestration/conversation-state');
const { decisionSchema, questionFields } = require('../schemas/decision.schema');

// Job verbs: "to fix/unblock ..." describes the work, never a destination.
// Every "to ..." rule below uses this one list.
const jobVerbs = 'repair|fix|install|replace|clean|paint|unblock|unclog|service|check';
const placeWord = String.raw`(?:in|at|to(?! (?:${jobVerbs})\b))`;
const directPattern = new RegExp(String.raw`^(?:Actually,\s*)?(?:I|We) (?:need|want|would like) (.+?) ${placeWord} (.+)$`, 'iu');
const sendPattern = new RegExp(String.raw`^(?:Please\s+)?(?:send|arrange|find|book|schedule) (.+?) ${placeWord} (.+)$`, 'iu');
const movePattern = new RegExp(String.raw`\b(?:send|arrange|come|move|relocate|change)\b.*\b${placeWord}\b`, 'iu');
const jobRequestPattern = new RegExp(String.raw`^(?:Please |Can you |Could you )?(?:send|arrange|find|book|schedule) (?:me )?(?:a |an )?(?:plumber|electrician|cleaner|painter|handyman|technician|someone) to (?:${jobVerbs})\b`, 'iu');
const toPlacePattern = new RegExp(String.raw`\bto\s+(?!(?:${jobVerbs}|continue|confirm|explain|update|reconsider|know|see|turn)\b)`, 'iu');
// Place names in a picked label, e.g. "Burwood, Sydney NSW 2134" -> burwood, sydney.
// Street and house-number parts ("Kadikoy Street", "Kadikoy St 2150", "12 Darcy St")
// are not place evidence. Streets are dropped before the state/postcode cleanup.
const states = 'nsw|vic|qld|wa|sa|tas|act|nt';
const streetPart = new RegExp(String.raw` (?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|way|place|pl|court|ct|crescent|cres|parade|pde|highway|hwy|boulevard|blvd|terrace|tce|close|circuit|square|sq|sokak|sokagi|sk|cadde|caddesi|cd|bulvar|bulvari)(?: (?:${states}))?(?: \d{3,5})?$`, 'u');
const statePostcode = new RegExp(String.raw`(?: (?:${states}))? \d{4}$`, 'u');
function labelPlaces(label) {
  return (label || '').split(',').map(part => normalizePlaceLabel(part)).filter(part => !streetPart.test(part))
    .map(part => part.replace(statePostcode, '')).filter(part => part && !/\d/u.test(part));
}
const clauses = body => body.split(/[.!?;\n]+/u).map(q => q.trim()).filter(Boolean);
// A bounded indoor fixture relation is a repair detail, not city/address proof.
// Strip only this terminal phrase: any earlier or appended geography stays checked.
const localFixtureRelation = /\b(?:near|opposite) (?:the|my|our) (?:kitchen|bathroom) (?:window|door)$/iu;
function placeLabels(value) {
  const parts = value.split(',').map(s => s.trim());
  if (parts.length > 3 || parts.some(s => !/^[\p{L}\p{M}][\p{L}\p{M} '\u2019-]*$/u.test(s))) return null;
  return parts.map(normalizePlaceLabel);
}
function purpose(clause) {
  return /^(?:Actually,\s*)?(?:I|We) (?:need|want|would like)\b/iu.test(clause)
    && /\b(?:repairs?|repairing|fix(?:ing)?|unblock(?:ing)?|unclog(?:ging)?|install(?:ation|ing)?|replac(?:e|ement|ing)|clean(?:ing|er)?|paint(?:ing|er)?|plumb(?:ing|er)?|electrician|handyman|maintenance|service|provider|technician)\b/iu.test(clause)
    && !/\b(?:not|don't|cannot|can't|no longer|cancel)\b/iu.test(clause);
}
// Bounded English declarations. Unrecognized location instructions are never
// interpreted as authorization; unrelated requirements are not a revocation.
function boundedContinuation(quote) {
  // Full clauses only: trailing destinations/withdrawals must still fail closed.
  return /^(?:There is|There['’]s)(?: also)? (?:water(?: (?:dripping|leaking|pooling))?|a leak)(?: (?:under|underneath|below)(?: (?:the|my|our) (?:kitchen )?(?:sink|tap|faucet))?)?$/iu.test(quote)
    || /^(?:The|My|Our) (?:pipe|tap|faucet|sink|drain) is leaking$/iu.test(quote.replace(localFixtureRelation, '').trim())
    || /^(?:Please )?keep (?:repairing|fixing) (?:the |my |our )?(?:kitchen )?(?:tap|faucet|sink|drain)(?: as my main task)?$/iu.test(quote)
    || /^What (?:other )?options do I have$/iu.test(quote)
    || /^How much would it cost$/iu.test(quote)
    || /^(?:Can|Could) (?:someone|(?:a|the) provider|they) come tomorrow(?: (?:morning|afternoon|evening))?$/iu.test(quote);
}
function ordinaryRequirement(quote, activeScope) {
  // These clauses preserve existing authority only. They never authorize a
  // location, and unparsed public place mentions are checked separately.
  if (boundedContinuation(quote)) return activeScope;
  return purpose(quote)
    // Scope-only answers preserve active authority, never establish or revive
    // it (including via a carried form). Full-clause matches leave extra
    // destination/withdrawal wording and public-place checks fail-closed.
    || activeScope && (/^I mean (?:a |an |the )?(?:standard )?(?:(?:plumbing|electrical|cleaning|painting|faucet|tap|drain) )?(?:job|repair|installation|service)(?:,\s*(?:fixed price|hourly)(?: for (?:one|two|[1-9]\d{0,3}) (?:jobs?|hours?))?)?$/iu.test(quote)
      || /^The (?:materials|labou?r|tax|travel) (?:is|are) (?:included|excluded)$/iu.test(quote))
    // A price-comparison question changes no destination. Keep this bounded;
    // unparsed destinations and catalogue-place mentions are still checked.
      || /^Is the (?:quotation I received reasonable compared with comparable local listings|quote I received higher than comparable local listings)$/iu.test(quote)
    || /^(?:Please )?find (?:a |an |some )?(?:local )?(?:service )?providers?$/iu.test(quote)
    || jobRequestPattern.test(quote)
    // Symptom wording only (including progressive forms such as "keeps dripping");
    // in/at/near destinations and catalogue place names are still checked separately.
    || /^(?:Actually,\s*)?(?:The|My|Our|It)\b.*\b(?:leak(?:s|ing)?|drip(?:s|ping)?|running|overflowing|flooding|clogg(?:ed|ing)|broken|burst|cracked|damaged|noisy|block(?:ed|ing)|stuck|jammed|loose|frozen|flicker(?:s|ing)?|trip(?:s|ping)|spark(?:s|ing)|buzz(?:es|ing)|rattl(?:es|ing)|cooling|heating|draining|flushing|working|works|pressure|temperature|stops?|starts?)\b/iu.test(quote)
    || /^(?:Please )?(?:update|reconsider|explain|compare|describe|show|tell)\b.*\b(?:requirements?|needs?|provider|service|price|cost|repair|details?|recommendation)\b/iu.test(quote)
    || /^(?:What|How|Can you|Could you)\b.*\b(?:price|cost|requirements?|provider|service|repair|details?|recommendation)\b/iu.test(quote)
    || /^(?:Please )?(?:reconsider|continue)(?: now| again)?$/iu.test(quote)
    || /^(?:Only verified providers|Allow unverified providers|Require published schedule overlap|Schedule overlap is optional)$/iu.test(quote)
    || /^(?:My|Our|The) budget is (?:\d+(?:\.\d{1,2})? [A-Z]{3}|[A-Z]{3} \d+(?:\.\d{1,2})?)$/u.test(quote)
    || /^(?:Thanks|Thank you|Yes|No|Okay|OK|Continue)$/iu.test(quote);
}
function unparsedDestination(quote) {
  // An existential "There is" is not a deictic "over there". Strip only the
  // prefix of an already bounded continuation; never ignore arbitrary text.
  const destinationText = boundedContinuation(quote) ? quote.replace(/^There(?: is|['’]s)\s+/iu, '') : quote;
  const withoutTime = destinationText.replace(/\b(?:at (?:night|noon|midnight|dawn|dusk)|in the (?:morning|afternoon|evening))\b/giu, '');
  // A job-request prefix cannot hide an unresolved relative service destination.
  const withoutLocalDetail = withoutTime.replace(localFixtureRelation, '');
  return /\b(?:in|at)\s+|\b(?:here|there|abroad|upstairs|downstairs)\b/iu.test(withoutTime)
    || toPlacePattern.test(withoutTime)
    || /\b(?:near|opposite)\b/iu.test(withoutLocalDetail);
}
function language(body, activeScope = false, observer = null) {
  const items = clauses(body), destinations = [], positions = [], continuations = [];
  const ordinary = [];
  let uncertain = false, withdrawal = false, continuationNeedsScope = false;
  const diagnosticRules = new Set();
  for (const quote of items) {
    // This bounded question refers to existing authority; it supplies no place.
    // With no active location, the normal structured/clarification flow applies.
      if (/^How much does a plumber (?:normally )?cost in my area$/iu.test(quote)) { ordinary.push(quote); continue; }
    const incidental = quote.match(/^(?:My|Our) (?:friend|sister|brother|mother|father|colleague|neighbour|neighbor) (?:lives?|works?|is|was) in (.+)$/iu);
    if (incidental && placeLabels(incidental[1])
      && !/\b(?:and|but|then|instead|elsewhere|somewhere|not|need|want|service|send|move|change|use|location|destination|address)\b/iu.test(incidental[1])) continue;
    if (/^(?:(?:Actually,\s*)?I (?:don't|do not|no longer) need\b.*\b(?:in|at|to)\b|Not\s|Anywhere but\s|(?:Please )?(?:don't|do not) use (?:the |my )?(?:old |previous )?location\b)/iu.test(quote)
      || /^(?:Actually,\s*)?(?:I|We) (?:don't|do not|no longer) need (?:the service|this service|a plumber|an electrician|a cleaner|the repair)(?: anymore)?$/iu.test(quote)
      || /^(?:Please )?cancel (?:the |this |my )?(?:service|job|request|task)$/iu.test(quote)) {
      withdrawal = true; continue;
    }
    const same = quote.match(/^The (?:service )?location is (?:still|unchanged in) (.+)$/iu)
      || activeScope && quote.match(/^The (?:service )?address is (?:still|unchanged in) (.+)$/iu);
    if (same) { continuations.push(placeLabels(same[1])); continue; }
    const direct = quote.match(directPattern);
    const send = quote.match(sendPattern);
    // A bounded service-price inquiry explicitly names its comparison destination.
    // Stage the same owned proof as a declaration; resolution and provenance
    // validation must still establish authority. No free-form model place trust.
    const price = quote.match(/^How much does (?:a|an) (plumber|electrician|cleaner|painter|handyman|technician) (?:(?:usually|normally|typically) )?(?:charge|cost) in (.+)$/iu);
    const temporal = direct && /^(?:night|noon|midnight|dawn|dusk|the (?:morning|afternoon|evening))$/iu.test(direct[2]);
    if (!temporal && (direct || send) && purpose('I need ' + (direct || send)[1])) {
      destinations.push(placeLabels((direct || send)[2])); continue;
    }
    if (price) { destinations.push(placeLabels(price[2])); continue; }
    const position = explicitPlaceLabels(body, quote);
    if (position) { positions.push(position); continue; }
    if (/\b(?:elsewhere|somewhere|wherever|instead|other (?:place|location|address|city|district|town)|another (?:place|location|address|city|district|town)|different (?:place|location|address|city|district|town)|destination|service address)\b/iu.test(quote)
      || /\b(?:send|come|move|relocate|work|do|perform)\b.*\b(?:there|here)\b/iu.test(quote)
      || /^(?:The|My|Our) (?:kitchen|bathroom|sink|tap|faucet|drain|property|building|job|service) (?:is|will be|is located) (?:in|at)\b/iu.test(quote)
      || /\b(?:at|for) (?:my|our|the) (?:home|house|office)\b/iu.test(quote)
      || movePattern.test(quote)
      || /\b(?:service|repair|plumber|electrician|provider|technician|job)\b.*\b(?:in|at)\b/iu.test(quote)
      || /\b(?:location|address|destination)\b/iu.test(quote)) {
      if (!temporal) { uncertain = true; diagnosticRules.add('UNRECOGNIZED_LOCATION_INSTRUCTION'); }
    } else if (boundedContinuation(quote) && !activeScope) continuationNeedsScope = true;
    else if (!ordinaryRequirement(quote, activeScope)) { uncertain = true; diagnosticRules.add('UNRECOGNIZED_CLAUSE'); }
    if (unparsedDestination(quote)) { uncertain = true; diagnosticRules.add('UNPARSED_DESTINATION'); }
    ordinary.push(quote);
  }
  // A continuation supplies no authority. A separate explicit service/place
  // declaration may still stage proof through the existing resolver/binder.
  if (continuationNeedsScope && !destinations.length && !(positions.length && items.some(purpose))) { uncertain = true; diagnosticRules.add('CONTINUATION_WITHOUT_AUTHORITY'); }
  try { if (typeof observer === 'function') observer({uncertain,withdrawal,rule_codes:[...diagnosticRules]}); } catch { /* Diagnostics cannot affect parsing. */ }
  return { destinations, positions, continuations, uncertain, withdrawal,
    purpose: items.some(purpose), ordinary };
}
async function locationMatches(labels, catalog, client) {
  if (!labels?.length || labels.some(x => !x)) return [];
  const rows = await catalog.matchingPlaceLabel(labels[0], client);
  if (rows.length > 10) return [];
  return rows.filter(row => labels.slice(1).every(label => [row.city, row.district, row.country_code]
    .filter(Boolean).map(normalizePlaceLabel).includes(label)));
}
async function linkedAnswer(state, turn, conversationId, client, questionId = null) {
  const pending = state.metadata.pending_clarification, id = questionId || pending?.assistant_message_id;
  if (!id || !placeLabels(turn.body.replace(/[.!?]+$/u, '').trim())) return false;
  const row = (await client.query("SELECT id,sequence_no,structured_content FROM ai_messages WHERE conversation_id=$1 AND id=$2 AND role='assistant'", [conversationId, id])).rows[0];
  const result = decisionSchema.safeParse({ status: row?.structured_content?.status, clarification: row?.structured_content?.clarification });
  if (!result.success || result.data.status !== 'clarification'
    || !questionFields[result.data.clarification.question]?.includes('location_ref')
    || !result.data.clarification.missing_fields.includes('location_ref')
    || BigInt(row.sequence_no) >= BigInt(turn.sequence_no)) return false;
  if (!questionId && (pending.question !== result.data.clarification.question
    || requestHash(pending.missing_fields) !== requestHash(result.data.clarification.missing_fields))) return false;
  return !(await client.query("SELECT id FROM ai_messages WHERE conversation_id=$1 AND sequence_no>$2 AND sequence_no<$3 LIMIT 1",
    [conversationId, row.sequence_no, turn.sequence_no])).rows.length;
}
async function prepareLocationAuthority(original, turn, { catalog, client, conversationId, observer = null }) {
  const state = taskStateSchema.parse(original), previous = state.metadata.location_authority;
  const notify = info => { try { if (typeof observer === 'function') observer(info); } catch { /* Diagnostics only. */ } };
  const active = hasActiveLocationAuthority(state), parsed = language(turn.body, active, notify);
  // Unknown clauses fail closed. Even recognized requirement grammar cannot
  // hide an unparsed catalogue destination. This query grants no authority and
  // never reads private addresses.
  if (!parsed.uncertain && parsed.ordinary.length
    && await catalog.publicPlaceMentionExists(parsed.ordinary.join(' '), client)) { parsed.uncertain = true; notify({uncertain:true,withdrawal:parsed.withdrawal,rule_codes:['CATALOGUE_PUBLIC_PLACE_MENTION']}); }
  const selected = turn.structured_content?.context?.location;
  // Fixed whole-message confirmations of the form selection sent in this same turn.
  // The phrase alone (without a selection) grants nothing; see docs/ai-v3-api.md.
  if (selected && formConfirmation.test(turn.body.trim())) { parsed.uncertain = false; notify({uncertain:false,withdrawal:parsed.withdrawal,rule_codes:['CURRENT_STRUCTURED_FORM_CONFIRMATION_OVERRIDE']}); }
  const currentId = state.metadata.location?.source_id;
  const sameSelected = selected && (currentId ? selected.location_id === currentId
    : selected.latitude === state.metadata.location?.latitude && selected.longitude === state.metadata.location?.longitude);
  const definitions = [...parsed.destinations, ...parsed.continuations,
    ...(!parsed.destinations.length ? parsed.positions : [])];
  const matches = await Promise.all(definitions.map(labels => locationMatches(labels, catalog, client)));
  let target = null, kind = null, clarificationId = null, formAgrees = false;
  const ids = matches.map(rows => rows.length === 1 ? rows[0].id : null);
  const explicit = parsed.destinations.length > 0;
  const contextPurpose = parsed.purpose && parsed.positions.length > 0;
  if (parsed.withdrawal) kind = 'withdrawal';
  else if (parsed.uncertain && (active || selected || parsed.purpose || parsed.destinations.length)) kind = 'uncertain';
  else if (definitions.length) {
    if (active && !currentId && (!selected || sameSelected)) {
      // A user-selected point has no catalogue geography. Continuity may match
      // the same owned declaration/selection label, never guessed coordinates.
      const old = (await client.query("SELECT id,body,sequence_no,structured_content FROM ai_messages WHERE conversation_id=$1 AND id=$2 AND role='user' AND sequence_no<$3 AND processing_status='completed'",
        [conversationId, previous.source_message_id, turn.sequence_no])).rows[0];
      const selection = old?.structured_content?.context?.location;
      const prior = old ? language(old.body) : null;
      const labels = prior ? [...prior.destinations, ...prior.positions,
        ...(selection?.label ? [placeLabels(selection.label)] : [])].filter(Boolean) : [];
      if (old && Number(old.sequence_no) === previous.source_sequence_no
        && selection?.latitude === state.metadata.location.latitude && selection?.longitude === state.metadata.location.longitude
        && previous.quotes.every(q => old.body.includes(q) && state.source_refs.some(r => r.field === 'location_ref' && r.message_id === old.id && r.quote === q))
        && definitions.every(next => next && labels.some(priorLabels => next.includes(priorLabels[0]) && next.every(label => priorLabels.includes(label))))) {
        return { state, changed: false, revoke: false };
      }
    }
    // A picked point may be outside the catalogue. Text naming a whole place part
    // of its label is not a conflict; the point itself stays the selection.
    const formPlaces = selected && !selected.location_id ? labelPlaces(selected.label) : [];
    formAgrees = formPlaces.length > 0 && definitions.every(labels => labels?.length && labels.every(label => formPlaces.includes(label)));
    // An explicit form ID may disambiguate matching public catalogue labels.
    const matchingForm = selected?.location_id && matches.every(rows => rows.some(row => row.id === selected.location_id));
    const specific = state.metadata.location?.district || state.metadata.location?.city;
    const sameKnownPlace = active && specific && definitions.every(labels => labels?.includes(normalizePlaceLabel(specific))
      && labels.every(label => [state.metadata.location.city, state.metadata.location.district, state.metadata.location.country_code]
        .filter(Boolean).map(normalizePlaceLabel).includes(label))) && matches.every(rows => rows.some(row => row.id === currentId));
    if (matchingForm) target = selected.location_id;
    else if (sameKnownPlace) target = currentId;
    else if (ids.length && ids.every(id => id && id === ids[0])) target = ids[0];
    if (!target && !formAgrees) kind = active || explicit || contextPurpose || selected ? 'conflict' : null;
    else if (active && target === currentId && (!selected || sameSelected)) return { state, changed: false, revoke: false };
    else if (explicit || contextPurpose) kind = 'service_text';
    else if (active) kind = 'uncertain';
  }
  if (selected && definitions.length && !formAgrees && !['conflict', 'uncertain', 'withdrawal'].includes(kind)
    && (!selected.location_id || !matches.every(rows => rows.some(row => row.id === selected.location_id)))) {
    // A selector cannot override a different textual destination. A point has no
    // catalogue geography, so it only agrees through its own label (formAgrees).
    // Valid same-place cases already returned above.
    kind = 'conflict'; target = null;
  }
  if (selected && !['conflict', 'uncertain', 'withdrawal'].includes(kind)) {
    if (active && sameSelected && !kind) return { state, changed: false, revoke: false };
    kind = 'structured'; target = selected.location_id || null;
  }
  if (!kind && await linkedAnswer(state, turn, conversationId, client)) {
    const rows = await locationMatches(placeLabels(turn.body.replace(/[.!?]+$/u, '').trim()), catalog, client);
    kind = rows.length === 1 ? 'clarification' : 'uncertain'; target = rows.length === 1 ? rows[0].id : null;
    clarificationId = state.metadata.pending_clarification.assistant_message_id;
  }
  // A bare alternative catalogue place is uncertain, not a service request.
  if (!kind && active && !definitions.length && clauses(turn.body).length === 1) {
    const rows = await locationMatches(placeLabels(turn.body.replace(/[.!?]+$/u, '').trim()), catalog, client);
    if (rows.length) kind = 'uncertain';
  }
  const legacy = !active && state.metadata.field_status.location_ref === 'user_confirmed';
  if (legacy && !kind) kind = 'uncertain';
  const revoke = Boolean(kind && (active || legacy));
  if (kind) {
    state.metadata.location_authority = { status: 'pending', revision: previous.revision + (revoke ? 1 : 0),
      source_message_id: turn.id, source_sequence_no: Number(turn.sequence_no), quotes: [turn.body], kind,
      target_location_id: target, active_ref: null, clarification_message_id: clarificationId };
    state.metadata.field_status.location_ref = 'unknown';
  }
  return { state, changed: requestHash(state) !== requestHash(taskStateSchema.parse(original)), revoke };
}
// English plus the Turkish UI wording. Keep in sync with frontend/src/api/aiV3Protocol.ts.
const formConfirmation = /^(?:Selected service destination|Selected service point|Use this service location|Confirm this service location|(?:Please )?use (?:the location I selected|my selected location|the selected location)|Bu hizmet konumunu kullan|Seçtiğim konumu kullan)[.!?]?$/iu;
function hasActiveLocationAuthority(state) {
  const a = state.metadata.location_authority;
  return Boolean(a?.status === 'active' && a.active_ref && a.active_ref === state.location_ref
    && state.metadata.field_status.location_ref === 'user_confirmed' && state.metadata.location?.ref === state.location_ref
    && a.target_location_id === state.metadata.location.source_id && a.source_message_id && a.source_sequence_no > 0
    && a.quotes.length && ['structured', 'service_text', 'clarification'].includes(a.kind));
}
async function locationAuthorization(location, refs, ctx) {
  const a = ctx.state.metadata.location_authority;
  if (!a || a.status !== 'pending' || a.source_message_id !== ctx.scope.turn_id
    || !['structured', 'service_text', 'clarification'].includes(a.kind)) return null;
  const source = refs.find(({ message, ref }) => message.id === a.source_message_id
    && Number(message.sequence_no) === a.source_sequence_no && a.quotes.includes(ref.quote) && message.body.includes(ref.quote));
  if (!source) return null;
  if (a.kind === 'structured') {
    const selection = source.message.structured_content?.context?.location;
    if (!selection || (location.source === 'database_location' ? selection.location_id !== location.source_id
      : selection.latitude !== location.latitude || selection.longitude !== location.longitude)) return null;
  } else {
    if (location.source !== 'database_location' || a.target_location_id !== location.source_id) return null;
    if (!ctx.ledger.results.some(r => r.tool_name === 'resolve_location' && !r.data.ambiguous
      && r.data.matches.length === 1 && r.data.matches[0].location_id === location.source_id && r.data.matches[0].location_ref === location.ref)) return null;
    if (a.kind === 'clarification') {
      if (!await linkedAnswer(ctx.state, source.message, ctx.scope.conversation_id, ctx.client, a.clarification_message_id)) return null;
      const rows = await locationMatches(placeLabels(source.message.body.replace(/[.!?]+$/u, '').trim()), ctx.catalog, ctx.client);
      if (rows.length !== 1 || rows[0].id !== location.source_id) return null;
    } else {
      const parsed = language(source.message.body);
      const labels = parsed.destinations.length ? parsed.destinations : parsed.purpose ? parsed.positions : [];
      if (parsed.uncertain || parsed.withdrawal || !labels.length) return null;
      const matches = await Promise.all(labels.map(l => locationMatches(l, ctx.catalog, ctx.client)));
      if (!matches.every(rows => rows.length === 1 && rows[0].id === location.source_id)) return null;
    }
  }
  return { ...a, status: 'active', revision: a.revision + 1, active_ref: location.ref, target_location_id: location.source_id };
}
async function activeSourceIsOwned(state, ctx) {
  if (!hasActiveLocationAuthority(state)) return false;
  const a = state.metadata.location_authority;
  const source = (await ctx.client.query("SELECT id,body,sequence_no,structured_content FROM ai_messages WHERE conversation_id=$1 AND id=$2 AND role='user' AND sequence_no<=$3 AND (processing_status='completed' OR (id=$4 AND processing_status='processing'))",
    [ctx.scope.conversation_id, a.source_message_id, ctx.turn.sequence_no, ctx.scope.turn_id])).rows[0];
  if (!source || Number(source.sequence_no) !== a.source_sequence_no || !a.quotes.every(quote => source.body.includes(quote)
    && state.source_refs.some(ref => ref.field === 'location_ref' && ref.message_id === source.id && ref.quote === quote))) return false;
  if (a.kind === 'structured') {
    const selected = source.structured_content?.context?.location, l = state.metadata.location;
    return Boolean(selected && (l.source === 'database_location' ? selected.location_id === l.source_id
      : selected.latitude === l.latitude && selected.longitude === l.longitude));
  }
  if (a.kind === 'clarification') {
    const rows = await locationMatches(placeLabels(source.body.replace(/[.!?]+$/u, '').trim()), ctx.catalog, ctx.client);
    return rows.length === 1 && rows[0].id === a.target_location_id
      && await linkedAnswer(state, source, ctx.scope.conversation_id, ctx.client, a.clarification_message_id);
  }
  const parsed = language(source.body);
  if (parsed.uncertain || parsed.withdrawal) return false;
  const labels = parsed.destinations.length ? parsed.destinations : parsed.purpose ? parsed.positions : [];
  if (!labels.length) return false;
  const matches = await Promise.all(labels.map(l => locationMatches(l, ctx.catalog, ctx.client)));
  return matches.every(rows => rows.length === 1 && rows[0].id === a.target_location_id);
}
module.exports = { prepareLocationAuthority, hasActiveLocationAuthority, activeSourceIsOwned, locationAuthorization, placeLabels, language };
