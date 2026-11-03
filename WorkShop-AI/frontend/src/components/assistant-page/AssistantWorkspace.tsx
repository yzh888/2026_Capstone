import { Link } from 'react-router-dom';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiContext, AiRecommendation, PricingSelection, PublicResponse, TaskField } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';

import { AiV3RecommendationList, caveatText } from '../assistant/AiV3RecommendationCard';
import { clarificationOptionKeys, clarificationQuestionKeys, locationConfirmationText, replyMessages } from '../../api/aiV3Protocol';
import { useAssistantDraftContext } from './useAssistantDraftContext';
import { AssistantComposer } from './AssistantComposer';
import { VoiceOrb } from './VoiceOrb';
import { useVoiceInput } from '../../hooks/useVoiceInput';
import styles from './AssistantWorkspace.module.css';

import { useTranslation } from 'react-i18next';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { formatLocale } from '../../i18n';
import { PricingAnalysisView } from '../assistant/PricingAnalysisView';
import type { PricingCapability } from '../../hooks/usePricingCapability';
import { canUseAiRecommendation, canUsePricingContext, canSelectPricingPackage, useRecommendationExpiry } from '../../utils/locationAuthority';

// Fixed backend wording for the objective question (see aiV3Protocol questionFields); it opens the replacement prompt.
const OBJECTIVE_QUESTION = 'Should I keep the current service objective and add details, or would you like to confirm a replacement in Search?';
const iconProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const SearchIcon = () => <svg {...iconProps} width={16} height={16}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
const WarningIcon = () => <svg {...iconProps}><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.5" /></svg>;
const MatchesIcon = () => <svg {...iconProps}><path d="m4 7 2 2 3-3M4 15l2 2 3-3M13 8h7M13 16h7" /></svg>;
const shortcutIcons = {
  plumbing: <svg {...iconProps} width={22} height={22}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6z" /></svg>,
  cleaning: <svg {...iconProps} width={22} height={22}><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></svg>,
  cooling: <svg {...iconProps} width={22} height={22}><path d="M12 2v20M4.9 6.5l14.2 11M4.9 17.5l14.2-11" /><path d="m9.5 3.5 2.5 2 2.5-2M9.5 20.5l2.5-2 2.5 2" /></svg>,
};
/** Secondary route to the ordinary Search page; it carries no AI-derived filters. */
function BrowseServices({ label }: { label: string }) {
  return <Link className={styles.browseButton} to="/customer/search"><SearchIcon />{label}</Link>;
}
function listText(items: string[]) {
  try { return new Intl.ListFormat(formatLocale(), { type: 'conjunction' }).format(items); } catch { return items.join(', '); }
}
function AssistantResponse({ response, active, disabled, detailsDisabled, answer, onDetails, onPackage, authorityActive }: { onPackage?:(id:string)=>void; authorityActive:boolean; response: PublicResponse; active: boolean; disabled: boolean; detailsDisabled: boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void }) {
  const { t, i18n } = useTranslation();
  const [matchNotesOpen, setMatchNotesOpen] = useState(false);
  const matchNotesId = useId();
  const fieldName = (field: TaskField) => t(`assistant.fields.${field}`, { defaultValue: field.replaceAll('_', ' ') });
  // Fixed server texts are translated by their stable values; anything unrecognised is shown as sent.
  const known = (key: string | undefined, fallback: string) => key && i18n.exists(key) ? t(key as never) as string : fallback;
  const message = known(replyMessages[response.status] === response.message ? `assistant.reply.${response.status}` : undefined, response.message);
  const question = (value: string) => value === OBJECTIVE_QUESTION ? t('assistant.workspace.changeQuestion') : known(clarificationQuestionKeys[value] && `assistant.questions.${clarificationQuestionKeys[value]}`, value);
  const optionLabel = (value: string) => known(clarificationOptionKeys[value] && `assistant.options.${clarificationOptionKeys[value]}`, value);
  if(response.status==='pricing_analysis')return <PricingAnalysisView response={response} active={active&&!disabled&&authorityActive} onPackage={onPackage}/>;
  const clarification = response.status === 'clarification' ? response.clarification : null;
  const asked = clarification ? question(clarification.question) : '';
  // The fixed clarification preface only repeats "answer the question", so the question itself leads.
  const showMessage = !clarification || (response.message !== replyMessages.clarification && message !== asked);
  // Recognised questions already name what is needed; only free-form questions get a field hint.
  const fieldHint = clarification && !clarificationQuestionKeys[clarification.question] && clarification.question !== OBJECTIVE_QUESTION && clarification.missing_fields.length > 0
    ? t('assistant.conversation.needsDetails', { fields: listText(clarification.missing_fields.map(fieldName)) }) : null;
  // The server may repeat a caveat for several cards; show each distinct limit once.
  const caveats = 'caveats' in response ? [...new Set(response.caveats.map(caveat => caveatText(i18n, caveat)))] : [];
  const limits = caveats;
  if (response.status === 'recommendations') {
    const expired = response.recommendations.some(card => Date.parse(card.expires_at) <= Date.now());
    // The price note covers both price caveats; keep every other server caveat visible in the disclosure.
    const detailCaveats = [...new Set(response.caveats.filter(caveat => caveat.code !== 'reference_price_only' && caveat.code !== 'quote_required').map(caveat => caveatText(i18n, caveat)))];
    const hasIncompleteCaveat = response.caveats.some(caveat => caveat.code === 'incomplete_candidate_set');
    // Keep material status beside the disclosure control, including on historical turns.
    const statusNotes = [expired ? t('assistant.matches.expired') : !active ? t('assistant.matches.earlierResults')
      : !authorityActive ? t('assistant.matches.confirmLocation') : null,
    !response.coverage.search_complete ? t('assistant.matches.partial') : null].filter(Boolean);
    return <section className={styles.matches} aria-labelledby={`matches-${response.task_revision}-${response.recommendations[0]?.service_id ?? 'none'}`}>
      <header className={styles.matchesHeader}><MatchesIcon /><h3 id={`matches-${response.task_revision}-${response.recommendations[0]?.service_id ?? 'none'}`}>{t('assistant.matches.title')}</h3></header>
      {showMessage && response.message !== replyMessages.recommendations && <p className={styles.matchesIntro}>{message}</p>}
      <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} detailsDisabled={detailsDisabled} />
      <div className={styles.matchFooter}>
        {statusNotes.length > 0 && <p className={styles.matchStatus}>{statusNotes.join(' · ')}</p>}
        <button type="button" className={styles.matchNotesToggle} aria-expanded={matchNotesOpen} aria-controls={matchNotesId} onClick={() => setMatchNotesOpen(open => !open)}>
          {t('assistant.matches.aboutResults')}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
      <div id={matchNotesId} className={styles.matchNotesPanel} hidden={!matchNotesOpen}>
        <p><strong>{t('assistant.matches.priceLabel')}</strong> {t('assistant.matches.priceInfo')}</p>
        <p><strong>{t('assistant.matches.listingLabel')}</strong> {t('assistant.matches.listingInfo')}</p>
        {detailCaveats.length > 0 && <ul aria-label={t('assistant.conversation.responseCaveats')}>{detailCaveats.map(text => <li key={text}>{text}</li>)}</ul>}
        {!response.coverage.search_complete && !hasIncompleteCaveat && <p>{t('assistant.conversation.coveragePartial')}</p>}
      </div>
      {active && <BrowseServices label={t('assistant.matches.browseMore')} />}
    </section>;
  }
  return <>
    {showMessage && <p>{message}</p>}
    {clarification && <section className={`assistant-clarification ${styles.questionCard}`} aria-label={t('assistant.conversation.clarification')}>
      <p className={styles.questionLabel}>{t('assistant.conversation.quickQuestion')}</p>
      <h3 className={styles.question}>{asked}</h3>
      {fieldHint && <p className={styles.hint}>{fieldHint}</p>}
      {active && <div className="assistant-options">{clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{optionLabel(option)}</button>)}</div>}
    </section>}
    {limits.length > 0 && <ul className={styles.caveats} aria-label={t('assistant.conversation.responseCaveats')}>{limits.map(text => <li key={text}>{text}</li>)}</ul>}
    {'coverage' in response && !response.coverage.search_complete && <p className={styles.hint}>{t('assistant.conversation.coveragePartial')}</p>}
    {response.status === 'no_match' && <p>{t('assistant.conversation.noMatchHint')}</p>}
    {active && (response.status === 'no_match' || response.status === 'unavailable' || response.status === 'out_of_scope') && <BrowseServices label={t('assistant.conversation.browse')} />}
  </>;
}
export function AssistantWorkspace({ controller: c, onDetails, onSubmitted, initialLocation = null, pricingCapability, initialPricingSelection, initialPricingContext }: { controller: AiConversationController; onDetails: (r: AiRecommendation, response: PublicResponse, turnId: string) => void; onSubmitted?: () => void; initialLocation?: SearchLocation | null; pricingCapability?:PricingCapability|null; initialPricingSelection?:PricingSelection; initialPricingContext?:AiContext }) {
  const { t, i18n } = useTranslation();
  const history = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  // History entries may be sanitized while this workspace is waiting for admission.
  // Keep its explicit draft locally; the controller owns immutable transport retries.
  const initialHandoff = useRef({ selection: initialPricingSelection, context: initialPricingContext }).current;
  const handoffConsumed = useRef(false);
  const handoffPending = !handoffConsumed.current && Boolean(initialHandoff.selection || initialHandoff.context) && !pricingCapability?.enabled;
  const drafts = useAssistantDraftContext(initialLocation);
  const objective = c.conversation?.task_state.needs.find(n => n.id === 'basic_service' && n.importance === 'preference');
  // The replacement prompt opens only when the user asks to change the request or the assistant asks the objective question.
  // It is bound to the conversation revision it was opened on; any newer saved state closes it.
  const [objectiveOpen, setObjectiveOpen] = useState<{ conversationId: string; revision: number } | null>(null);
  const [dismissedQuestion, setDismissedQuestion] = useState<string | null>(null);
  // Reloading saved state invalidates an open replacement prompt; the user must open it again on fresh state.
  useEffect(() => { if (c.phase === 'loading') setObjectiveOpen(null); }, [c.phase]);
  const [scheduleError, setScheduleError] = useState<UserMessage | null>(null);
  // A typed draft set aside while a location confirmation is sent; it is put back afterwards.
  const restoreDraft = useRef<{ text: string; sent: string } | null>(null);
  const send = (text: string, selection?: PricingSelection, replacement?: { needId: string; text: string }, options: { forceLocation?: boolean } = {}) => {
    if (!c.canSend || handoffPending || c.freshness !== 'confirmed' || !text.trim() || text.trim().length > 2000) return false;
    // An open replacement prompt must be explicitly answered; only its own action carries a replacement.
    if (replacement ? !objectivePrompt : objectivePrompt) return false;
    try {
      const prepared = drafts.prepare(Boolean(c.conversation?.task_state.starts_at), options);
      const handoff = pricingCapability?.enabled && !handoffConsumed.current ? initialHandoff.context : undefined;
      // Route drafts cannot grant objective-replacement permission.
      const { objective_change: _unconfirmedObjectiveChange, ...handoffContext } = handoff ?? {};
      const context: AiContext = { ...handoffContext, ...prepared.context,
        ...(replacement ? { objective_change: { action: 'replace' as const, need_id: replacement.needId, description: replacement.text } } : {}),
      };
      setScheduleError(null); setObjectiveOpen(null); followBottom.current = true;
      const delivery = c.send(text, Object.keys(context).length ? context : null, turnId => {
        prepared.admitted(turnId);
        handoffConsumed.current = true;
        // The confirmation phrase is not the user's own message: restore what they had typed.
        const kept = restoreDraft.current;
        if (kept && kept.sent === text) { restoreDraft.current = null; if (kept.text) c.setDraft(kept.text); }
      }, pricingCapability?.enabled ? { version: pricingCapability.response_version,
        selection: selection ?? (!handoffConsumed.current ? initialHandoff.selection : undefined) } : undefined);
      // send() synchronously captures its receipt before the first network await.
      // Removing route drafts must not consume the local draft before admission.
      onSubmitted?.();
      void delivery;
      return true;
    } catch (error) { setScheduleError({ error }); return false; }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); send(c.draft); };
  // "Use this location" sends the backend's fixed confirmation together with the selected place.
  // Free text (including the user's draft) is never used here: it could be read as an uncertain place.
  const confirmLocation = () => {
    if (!drafts.location) return;
    const phrase = i18n.resolvedLanguage?.startsWith('tr') ? locationConfirmationText.tr : locationConfirmationText.en;
    const typed = c.draft;
    restoreDraft.current = { text: typed, sent: phrase };
    if (!send(phrase, undefined, undefined, { forceLocation: true })) restoreDraft.current = null;
  };
  // If the confirmation was not admitted, the composer still holds the phrase: give the typed text back.
  useEffect(() => {
    const kept = restoreDraft.current;
    if (!kept || ['sending', 'processing', 'loading'].includes(c.phase)) return;
    restoreDraft.current = null;
    if (c.draft === kept.sent) c.setDraft(kept.text);
  }, [c.phase, c.draft, c.setDraft]);
  useEffect(() => {
    const el = history.current;
    if (el && followBottom.current) el.scrollTop = el.scrollHeight;
  }, [c.messages.length, c.phase]);
  const latest = [...c.messages].reverse().find(m => m.role === 'assistant' && m.response);
  useRecommendationExpiry(latest?.response??null);
  const authorityActive=canUseAiRecommendation(c.conversation,c.turn?.response??latest?.response??null);
  const packageAction=pricingCapability?.enabled?(id:string)=>send('Compare this service price with comparable local listings.',{package_id:id}):undefined;
  const replayPresent = c.messages.some(m => m.role === 'assistant' && m.turn_id === c.turn?.turn_id);
  // The newest assistant response decides which optional controls are offered next to the composer.
  const lastMessage = c.messages.at(-1);
  const showTurn = Boolean(c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase));
  const activeKey = showTurn ? `turn:${c.turn?.turn_id}` : lastMessage?.role === 'assistant' ? lastMessage.id : null;
  const activeResponse = showTurn ? c.turn?.response : lastMessage?.role === 'assistant' ? lastMessage.response : null;
  const question = activeResponse?.status === 'clarification' && c.canSend ? activeResponse.clarification : null;
  const asking = { location: Boolean(question?.missing_fields.includes('location_ref')),
    schedule: Boolean(question?.missing_fields.some(field => field === 'starts_at' || field === 'ends_at' || field === 'timezone')) };
  const askedObjective = Boolean(objective && question?.question === OBJECTIVE_QUESTION && activeKey !== dismissedQuestion);
  const openedObjective = Boolean(objective && objectiveOpen && c.conversation?.id === objectiveOpen.conversationId && c.conversation.state_revision === objectiveOpen.revision);
  const lastRequest = [...c.messages].reverse().find(m => m.role === 'user' && m.text?.trim())?.text?.trim() ?? '';
  // A typed draft is the replacement; when the assistant asked, the request that triggered the question is offered instead.
  const objectivePrompt = askedObjective || openedObjective ? { asked: askedObjective, replacement: c.draft.trim() || (askedObjective ? lastRequest : '') } : null;
  const detailsDisabled=!c.conversation || c.freshness !== 'confirmed' || ['loading', 'sending', 'processing', 'uncertain'].includes(c.phase) || Boolean(objectivePrompt);
  const keepObjective = () => { setObjectiveOpen(null); if (askedObjective) setDismissedQuestion(activeKey); };
  const changeObjective = () => {
    const text = objectivePrompt?.replacement ?? '';
    if (!objective || !text || text.length > 500 || text === objective.description) return;
    if (send(text, undefined, { needId: objective.id, text }) && askedObjective) setDismissedQuestion(activeKey);
  };
  const busy = ['loading', 'sending', 'processing'].includes(c.phase);
  // Reload is a recovery action: offer it only when saved state needs rechecking, not on every healthy turn.
  const needsRecovery = Boolean(c.conversation || c.recoveryAvailable) && !busy && (['error', 'uncertain'].includes(c.phase)
    || Boolean(c.notice) || c.freshness === 'unconfirmed' || Boolean(c.conversation && !c.messages.length));
  const isNew = !c.conversation && !c.messages.length && !c.turn && ['empty', 'idle'].includes(c.phase);
  // Voice input fills the message box only; the user still reviews and sends it.
  const voice = useVoiceInput(i18n.resolvedLanguage?.startsWith('tr') ? 'tr-TR' : 'en-AU');
  const voiceDisabled = !c.canSend || handoffPending;
  const toggleVoice = () => {
    if (voice.listening) { voice.stop(); return; }
    if (!voice.supported) { document.getElementById('assistant-input')?.focus(); return; }
    voice.start(c.draft, text => c.setDraft(text.slice(0, 2000)));
  };
  const voiceHint = voice.listening ? t('assistant.voice.listening')
    : voice.error ? t(`assistant.voice.${voice.error}`)
    : voice.supported ? t('assistant.voice.tapToSpeak') : t('assistant.voice.unsupported');
  const incomplete = (status: string | null) => status === 'failed' || status === 'interrupted';
  // A failed user turn is "open" until a later turn completes; older attempts are kept but shown quietly.
  const openFailure = [...c.messages].reverse().find(m => m.role === 'user' && incomplete(m.status));
  const openFailureIndex = openFailure ? c.messages.indexOf(openFailure) : -1;
  const failureSuperseded = openFailureIndex >= 0 && c.messages.slice(openFailureIndex + 1).some(m => m.role === 'assistant' ? Boolean(m.response) : !incomplete(m.status));
  const failureNote = openFailure && !failureSuperseded ? openFailure.id : null;
  // The saved-turn notice duplicates the inline note on that message, so it is not repeated as a banner.
  const noticeKey = c.notice && 'key' in c.notice ? c.notice.key : null;
  const showNotice = Boolean(c.notice) && !(noticeKey === 'assistant.notices.turnNotCompleted' && failureNote);
  const emptySaved = Boolean(c.conversation && !c.messages.length && !busy && c.phase === 'idle');
  // Titles follow the real controller state: unknown delivery is "confirming", never "failed" or "saved".
  const status: { title: string; body: string } | null = showNotice && c.notice
    ? { title: c.phase === 'uncertain' ? t('assistant.status.confirmingTitle') : c.phase === 'error' ? t('assistant.status.errorTitle') : t('assistant.status.incompleteTitle'), body: userMessageText(c.notice) }
    : c.freshness === 'unconfirmed' && !busy ? { title: t('assistant.status.checkingTitle'), body: t('assistant.workspace.unconfirmed') }
    : emptySaved ? { title: t('assistant.status.emptyTitle'), body: t('assistant.status.emptyBody') }
    : ['error', 'uncertain'].includes(c.phase) || c.canRetry ? { title: t('assistant.status.confirmingTitle'), body: t('assistant.status.confirmingBody') } : null;
  const openObjective = () => { if (objective && c.conversation) setObjectiveOpen({ conversationId: c.conversation.id, revision: c.conversation.state_revision }); };
  // The saved problem description leads; the saved objective is used when no description has been recorded yet.
  const problem = c.conversation?.task_state.problem_description || objective?.description;
  return <section className={`conversation-assistant ${styles.workspace}`} aria-label={t('assistant.conversation.ariaLabel')}>
    {pricingCapability?.enabled && <section aria-label={pricingCapability.environment==='synthetic_development_only'?t('assistant.pricing.syntheticLabel'):t('assistant.pricing.pilotLabel')}>
      <p>{pricingCapability.environment==='synthetic_development_only'?t('assistant.pricing.syntheticBanner'):t('assistant.pricing.pilotBanner')}</p>
    </section>}
    {handoffPending && <p role="status" className={styles.hint}>{t('assistant.workspace.quoteNotReady')}</p>}
    {/* The saved service need leads the page; it comes from the last server read only. */}
    {problem && <section className={styles.requestSummary} aria-label={t('assistant.workspace.yourRequest')}>
      <div><h2>{t('assistant.workspace.yourRequest')}</h2><p>{problem}</p></div>
      {objective && !objectivePrompt && <button type="button" className={styles.textButton} disabled={!c.canSend || c.freshness !== 'confirmed'} onClick={openObjective}>{t('assistant.workspace.changeObjective')}</button>}
    </section>}
    {isNew ? <section className={styles.start} aria-labelledby="assistant-start-title">
      <p className={styles.eyebrow}>{t('assistant.start.eyebrow')}</p>
      <h2 id="assistant-start-title">{t('assistant.start.title')}</h2>
      <p className={styles.startSubtitle}>{t('assistant.start.subtitle')}</p>
      {/* Shortcuts only fill the message box; nothing is sent until the user submits it. */}
      <div className={styles.shortcuts} role="group" aria-label={t('assistant.start.shortcutsLabel')}>
        {(['plumbing', 'cleaning', 'cooling'] as const).map(key => <button key={key} type="button" className={styles.shortcut} disabled={!c.canSend || handoffPending}
          onClick={() => { c.setDraft(t(`assistant.start.${key}.text`)); document.getElementById('assistant-input')?.focus(); }}>
          {shortcutIcons[key]}<span className={styles.shortcutTitle}>{t(`assistant.start.${key}.label`)}</span><span className={styles.shortcutAction}>{t('assistant.start.useExample')}</span>
        </button>)}
      </div>
      <div className={styles.browseRow}><span>{t('assistant.start.orBrowse')}</span><BrowseServices label={t('assistant.conversation.browse')} /></div>
      <div className={styles.voiceStage}>
        <VoiceOrb className={styles.voiceOrb} mode={voice.listening ? 'listening' : 'idle'} level={voice.level}
          label={voice.listening ? t('assistant.voice.stop') : t('assistant.voice.start')} pressed={voice.listening}
          disabled={voiceDisabled} onClick={toggleVoice} />
        <p className={styles.voiceTagline}>{t('assistant.voice.tagline')}</p>
        <p className={styles.voiceHint} role="status">{voiceHint}</p>
      </div>
    </section> : <div className={`assistant-history ${styles.history}`} ref={history} onScroll={event => { const el = event.currentTarget; followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} role="log" aria-live="polite" aria-label={t('assistant.conversation.historyLabel')}>
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? t('assistant.conversation.userMessage') : t('assistant.conversation.assistantMessage')}>
        {/* The user's own messages are identified by alignment; assistant notes carry a small visible label. */}
        <strong className={m.role === 'user' || m.response?.status === 'recommendations' ? 'assistant-visually-hidden' : styles.speaker}>{m.role === 'user' ? t('assistant.conversation.you') : t('assistant.conversation.assistantLabel')}</strong>
        {m.role === 'user' ? <><p>{m.text}</p>{incomplete(m.status) ? m.id === failureNote
          ? <div className={styles.turnNotice} role="status">
              <WarningIcon />
              <div><p className={styles.turnNoticeTitle}>{t('assistant.status.turnFailedTitle')}</p><p>{t('assistant.status.turnFailedBody')}</p></div>
              {m.text && <button type="button" className={styles.secondaryButton} disabled={!c.canSend || c.freshness !== 'confirmed'} onClick={() => { c.setDraft(m.text ?? ''); document.getElementById('assistant-input')?.focus(); }}>{t('assistant.status.useAgain')}</button>}
            </div>
          : <small className={styles.attemptNote}>{t('assistant.status.earlierAttempt')}</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === c.messages.at(-1)?.id} authorityActive={m.response.status==='pricing_analysis'?canUsePricingContext(c.conversation,m.response)||canSelectPricingPackage(c.conversation,m.response):canUseAiRecommendation(c.conversation,m.response)} onPackage={packageAction} disabled={!c.canSend || c.freshness !== 'confirmed' || Boolean(objectivePrompt)} detailsDisabled={detailsDisabled || !m.turn_id} answer={c.setDraft} onDetails={r => { if (m.turn_id) onDetails(r, m.response!, m.turn_id); }} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong className={c.turn.response.status === 'recommendations' ? 'assistant-visually-hidden' : styles.speaker}>{t('assistant.conversation.assistantLabel')}</strong><AssistantResponse response={c.turn.response} active authorityActive={c.turn.response.status==='pricing_analysis'?canUsePricingContext(c.conversation,c.turn.response)||canSelectPricingPackage(c.conversation,c.turn.response):authorityActive} onPackage={packageAction} disabled={!c.canSend || c.freshness !== 'confirmed' || Boolean(objectivePrompt)} detailsDisabled={detailsDisabled} answer={c.setDraft} onDetails={r => { if (c.turn?.response) onDetails(r, c.turn.response, c.turn.turn_id); }} /></article>}
      {busy && <p role="status" className={styles.status}><VoiceOrb className={styles.thinkingOrb} mode="thinking" level={voice.level} size={44} label={t('assistant.voice.thinking')} /><span className={styles.dots} aria-hidden="true"><span /><span /><span /></span>{c.phase === 'loading' ? t('assistant.conversation.loadingSaved') : c.phase === 'sending' ? t('assistant.conversation.sending') : t('assistant.conversation.processing')}</p>}
    </div>}
    {c.nextCursor && <div className={styles.loadMore}>
      <p role="status">{t('assistant.conversation.moreAvailable')}</p>
      <button type="button" className={styles.quiet} disabled={busy || c.cooldownUntil > Date.now()} onClick={() => void c.loadMore()}>{t('assistant.conversation.loadMore')}</button>
    </div>}
    {/* One status banner for errors, unconfirmed delivery and recovery; it never claims success or failure it cannot confirm. */}
    {status && <div className={`assistant-notice ${styles.statusBanner}`} role={c.phase === 'error' ? 'alert' : 'status'}>
      <WarningIcon />
      <div className={styles.statusText}><p className={styles.statusTitle}>{status.title}</p><p>{status.body}</p>
        {showNotice && c.freshness === 'unconfirmed' && <p>{t('assistant.workspace.unconfirmed')}</p>}
        {c.cooldownUntil > Date.now() && <p>{t('assistant.conversation.cooldown', { time: new Date(c.cooldownUntil).toLocaleTimeString(formatLocale()) })}</p>}</div>
      <div className={`assistant-recovery ${styles.statusActions}`}>
        {c.canRetry && <button type="button" className={styles.secondaryButton} onClick={() => void c.retry()}>{t('assistant.status.tryAgain')}</button>}
        {needsRecovery && <button type="button" className={styles.secondaryButton} disabled={c.cooldownUntil > Date.now()} onClick={() => void c.reload()}>{t('assistant.status.checkAgain')}</button>}
        {/* Manual Search stays available whenever the assistant cannot continue. */}
        {c.phase === 'error' && <BrowseServices label={t('assistant.conversation.browse')} />}
      </div>
    </div>}
    {!status && c.cooldownUntil > Date.now() && <p role="status" className={styles.hint}>{t('assistant.conversation.cooldown', { time: new Date(c.cooldownUntil).toLocaleTimeString(formatLocale()) })}</p>}
    <AssistantComposer controller={c} blocked={handoffPending} drafts={drafts} error={scheduleError}
      clearError={() => setScheduleError(null)} onSubmit={submit}
      asking={asking} sendWithLocation={confirmLocation}
      objective={objective?.description} objectivePrompt={objectivePrompt}
      isNew={isNew}
      voice={{ supported: voice.supported, listening: voice.listening, disabled: voiceDisabled, toggle: toggleVoice }}
      keepObjective={keepObjective} changeObjective={changeObjective} />
  </section>;
}
