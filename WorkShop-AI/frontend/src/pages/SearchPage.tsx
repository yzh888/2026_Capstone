import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import '../search.css';
import '../assistant.css';
import { useAuth } from '../auth/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { useLocations } from '../hooks/useLocations';
import { AiConversationHistory } from '../components/assistant/AiConversationHistory';
import { toServicePresentation } from '../components/assistant/AiV3RecommendationCard';
import { ServiceDetailModal } from '../components/search/ServiceDetailModal';
import { aiSearchContext, emptySearchSchedule, type SearchSchedule } from '../utils/aiSearchContext';
import { providerTimezoneOptions } from '../utils/timezone';
import type { AiContext, AiRecommendation, PricingSelection } from '../types/aiV3';
import { usePricingCapability } from '../hooks/usePricingCapability';
import { usePricingAcceptanceReadiness } from '../hooks/usePricingAcceptanceReadiness';
import { categoriesApi } from '../api/categories';
import { LocationAutocomplete } from '../components/search/LocationAutocomplete';
import type { Category, SearchLocation } from '../types/api';
import { searchLocationFromParams } from '../utils/searchLocation';
import { userMessageText, type UserMessage } from '../utils/errors';
import { categoryLabel } from '../utils/category';
import { canUseAiRecommendation, useRecommendationExpiry } from '../utils/locationAuthority';

type InputReceipt = { version: number; turnId: string };
type ObjectiveConfirmation = { conversationId: string; revision: number; needId: string; previous: string; text: string };

const popularCategories = [
  { slug: 'cleaning', name: 'Cleaning', mark: 'CL', tone: 'sage', descriptionKey: 'cleaning' },
  { slug: 'electrician', name: 'Electrician', mark: 'EL', tone: 'sky', descriptionKey: 'electrician' },
  { slug: 'plumbing', name: 'Plumbing', mark: 'PL', tone: 'blue', descriptionKey: 'plumbing' },
  { slug: 'locksmith', name: 'Locksmith', mark: 'LK', tone: 'sand', descriptionKey: 'locksmith' },
  { slug: 'air-conditioner-maintenance', name: 'Air-conditioner Maintenance', mark: 'AC', tone: 'mint', descriptionKey: 'airConditionerMaintenance' },
  { slug: 'home-appliance-repair', name: 'Home Appliance Repair', mark: 'HR', tone: 'lilac', descriptionKey: 'homeApplianceRepair' },
] as const;

// after AI takein need delet
const categories = popularCategories;

// The search parser only understands English, so a prompt shows a translated label
// but fills the box with its English query.
const quickPrompts = [
  { labelKey: 'search.home.prompts.plumberTomorrow', query: 'Affordable plumber tomorrow morning' },
  { labelKey: 'search.home.prompts.washingMachine', query: 'Washing machine repair' },
  { labelKey: 'search.home.prompts.electricianIstanbul', query: 'Verified electrician in Istanbul' },
  { labelKey: 'search.home.prompts.cleaningWeekend', query: 'Home cleaning this weekend' },
] as const;

function SearchIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>;
}

function LocationIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

function SearchWorkspace() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const initial = useLocation().state as { assistantDraft?: string; pricingSelection?: PricingSelection; pricingContext?: AiContext } | null;
  const pricingCapability = usePricingCapability();
  const pricingReadiness = usePricingAcceptanceReadiness();
  const navigate = useNavigate();
  const rawId = searchParams.get('aiConversationId') ?? undefined;
  const invalidId = rawId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawId);
  const conversationId = invalidId ? undefined : rawId;
  const createdId = useRef<string | undefined>(undefined);
  const c = useAiConversation(conversationId, id => {
    createdId.current = id;
    setSearchParams({ aiConversationId: id }, { replace: true });
  });
  const [backendCategories, setBackendCategories] = useState<Category[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<SearchLocation | null>(() => searchLocationFromParams(searchParams));
  const [radiusKm, setRadiusKm] = useState(() => searchParams.get('radiusKm') ?? '10');
  const [schedule, setSchedule] = useState(emptySearchSchedule);
  const [inputVersions, setInputVersions] = useState({ location: 0, schedule: 0, admittedLocation: 0, admittedSchedule: 0 });
  const [inputReceipts, setInputReceipts] = useState<{ location?: InputReceipt; schedule?: InputReceipt }>({});
  const locationDirty = inputVersions.location > inputVersions.admittedLocation;
  const scheduleDirty = inputVersions.schedule > inputVersions.admittedSchedule;
  const failedDraft = (receipt: InputReceipt | undefined, version: number) => Boolean(receipt && receipt.version === version
    && c.freshness === 'confirmed' && ['idle', 'error'].includes(c.phase)
    && c.messages.some(message => message.role === 'user' && message.id === receipt.turnId && ['failed', 'interrupted'].includes(message.status ?? '')));
  const failedLocationDraft = failedDraft(inputReceipts.location, inputVersions.location);
  const failedScheduleDraft = failedDraft(inputReceipts.schedule, inputVersions.schedule);
  const savedTask = c.conversation?.task_state;
  const objective = savedTask?.needs.find(need => need.id === 'basic_service' && need.importance === 'preference');
  const [objectiveConfirmation, setObjectiveConfirmation] = useState<ObjectiveConfirmation | null>(null);
  const confirmationCurrent = Boolean(objectiveConfirmation && c.conversation?.id === objectiveConfirmation.conversationId
    && c.conversation.state_revision === objectiveConfirmation.revision && objective?.id === objectiveConfirmation.needId
    && objective.description === objectiveConfirmation.previous && c.draft.trim() === objectiveConfirmation.text && c.canSend);
  useEffect(() => { if (!confirmationCurrent) setObjectiveConfirmation(null); }, [confirmationCurrent]);
  const savedLocation = savedTask?.metadata.location;
  const savedTime = (timestamp: string) => savedTask?.timezone
    ? new Date(timestamp).toLocaleString('en-GB', { timeZone: savedTask.timezone, dateStyle: 'medium', timeStyle: 'short' }) : timestamp;
  const [error, setErrorValue] = useState<UserMessage|null>(null);
  const setError=(value:string)=>setErrorValue(!value?null:value==='Enter a service or describe what you need.'?{key:'search.home.emptyQuery'}:{error:new Error(value)});
  const [selected, setSelected] = useState<{ conversationId: string; recommendation: AiRecommendation } | null>(null);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const composer = useRef<HTMLInputElement>(null);
  const wasBusy = useRef(false);
  const { locations, status: locationsStatus } = useLocations();
  const [selectedCategory, setSelectedCategory] = useState(() => searchParams.get('category') ?? '');
  const previousId = useRef(rawId);
  // Bumped by New search or a switch to another conversation; older async work then stops touching the form.
  const searchGeneration = useRef(0);
  useEffect(() => { if (!rawId) c.setDraft((initial?.assistantDraft ?? searchParams.get('q') ?? '').slice(0, 2000)); }, []);
  useEffect(() => {
    if (previousId.current === rawId) return;
    const canonicalHandoff = !previousId.current && rawId === createdId.current;
    previousId.current = rawId;
    if (!canonicalHandoff) {
      searchGeneration.current++;
      setSelectedLocation(null); setSchedule(emptySearchSchedule());
      setInputReceipts({});
      setInputVersions({ location: 0, schedule: 0, admittedLocation: 0, admittedSchedule: 0 }); setError(''); setSelected(null);
    }
  }, [rawId]);
  // Restore focus after the modal's cleanup has removed background inertness.
  const closeDetails = useCallback(() => { setSelected(null); }, []);
  useEffect(() => { if (!selected) detailTrigger.current?.focus({ preventScroll: true }); }, [selected]);
  const latestResponse = c.messages.at(-1)?.role === 'assistant' ? c.messages.at(-1)?.response : null;
  useRecommendationExpiry(latestResponse);
  // Selected (form only) -> sent (admitted with a message) -> saved (server confirmed it).
  // Admission alone never means saved; only an active authority on the same point does.
  const locationSaved = Boolean(selectedLocation && savedTask?.metadata.location_authority?.status === 'active'
    && savedLocation?.latitude === selectedLocation.latitude && savedLocation?.longitude === selectedLocation.longitude);
  const locationStage = !selectedLocation ? 'none' : locationDirty ? 'selected' : locationSaved ? 'saved' : inputReceipts.location ? 'sent' : 'notIncluded';
  const askingLocation = latestResponse?.status === 'clarification'
    && Boolean(latestResponse.clarification?.missing_fields.includes('location_ref'))
    && savedTask?.metadata.location_authority?.status !== 'active';
  const currentRecommendations = latestResponse?.status === 'recommendations' && canUseAiRecommendation(c.conversation, latestResponse) ? latestResponse.recommendations : [];
  const currentSelection = selected && currentRecommendations.includes(selected.recommendation);
  useEffect(() => {
    if (!c.canSend || !currentSelection) setSelected(null);
  }, [c.canSend, currentSelection]);
  const openDetails = (recommendation: AiRecommendation) => {
    if (!c.canSend || !c.conversation || !canUseAiRecommendation(c.conversation, latestResponse) || !currentRecommendations.includes(recommendation)) return;
    detailTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelected({ conversationId: c.conversation.id, recommendation });
  };
  const reset = () => {
    searchGeneration.current++;
    c.startNew(); createdId.current = undefined; setSearchParams({}, { replace: true });
    setSelected(null); setSelectedLocation(null); setSchedule(emptySearchSchedule());
    setInputReceipts({});
    setInputVersions({ location: 0, schedule: 0, admittedLocation: 0, admittedSchedule: 0 }); setError('');
  };
  const send = (text: string, replacement?: ObjectiveConfirmation, pricingSelection?: PricingSelection, includeLocation = false) => {
    if (invalidId || !c.canSend || !pricingReadiness.ready) return;
    if (!text.trim()) { setError('Enter a service or describe what you need.'); return; }
    if (text.trim().length > 2000) { setError('Use 2,000 characters or fewer.'); return; }
    try {
      // A quotation handoff is an explicit draft for the first submission only.
      // Subsequent selections/context are inherited and revalidated by Backend.
      const quoteHandoff = pricingCapability?.enabled && !rawId && !c.messages.length ? initial : null;
      const suppliedForm = aiSearchContext(locationDirty || includeLocation ? selectedLocation : null, scheduleDirty ? schedule : null);
      const form = quoteHandoff?.pricingContext ? { ...quoteHandoff.pricingContext, ...suppliedForm } : suppliedForm;
      if (replacement && (!confirmationCurrent || replacement !== objectiveConfirmation)) {
        setObjectiveConfirmation(null); setError('Review the current objective and replacement again.'); return;
      }
      const context = replacement ? { ...form, objective_change: {
        action: 'replace' as const, need_id: replacement.needId, description: replacement.text,
      } } : form;
      setObjectiveConfirmation(null);
      setError(''); setSelected(null);
      // This callback travels with the immutable receipt through explicit retry.
      // Acknowledging an older field version cannot consume a newer edit. It
      // records admission only; committed task values/authority remain server-owned.
      const submitted = { location: context?.location ? inputVersions.location : null, schedule: context?.starts_at ? inputVersions.schedule : null };
      return c.send(text, context, turnId => {
        setInputVersions(current => ({ ...current,
          admittedLocation: Math.max(current.admittedLocation, submitted.location ?? 0),
          admittedSchedule: Math.max(current.admittedSchedule, submitted.schedule ?? 0),
        }));
        // Retain each field's own receipt across text-only follow-ups. A later
        // terminal failure can explain the draft without replaying old context.
        setInputReceipts(current => ({ ...current,
          ...(submitted.location !== null ? { location: { version: submitted.location, turnId } } : {}),
          ...(submitted.schedule !== null ? { schedule: { version: submitted.schedule, turnId } } : {}),
        }));
      }, pricingCapability?.enabled ? { version: pricingCapability.response_version,
        selection: pricingSelection ?? quoteHandoff?.pricingSelection } : undefined);
    } catch (caught) { setError((caught as Error).message); }
  };
  const confirmSelectedLocation = async () => {
    // The fixed confirmation text must not wipe what the user is still typing,
    // but only while the same search still owns the reply box.
    const generation = searchGeneration.current, unsent = c.draft;
    await send('Use this service location', undefined, undefined, true);
    if (unsent.trim() && generation === searchGeneration.current) c.setDraft(unsent);
  };
  const updateSchedule = (field: keyof SearchSchedule, value: string) => {
    setSchedule(current => ({ ...current, [field]: value }));
    setInputVersions(current => ({ ...current, schedule: current.schedule + 1 })); setError('');
  };
  const browse = () => {
    const next = new URLSearchParams({ page: '1' });
    if (c.draft.trim()) next.set('q', c.draft.trim());
    if (selectedCategory) next.set('category', selectedCategory);
    if (selectedLocation) {
      next.set('location', selectedLocation.label); next.set('lat', String(selectedLocation.latitude));
      next.set('lng', String(selectedLocation.longitude)); next.set('radiusKm', radiusKm);
    }
    navigate(`/customer/search/results?${next}`);
  };
  const hasLocation = selectedLocation !== null;


  useEffect(() => {
    let active = true;

    categoriesApi
      .list()
      .then((response) => {
        if (!active) return;
        setBackendCategories(response.categories);
      })
      .catch((error: unknown) => {
        if (!active) return;

        console.error('Category request failed', error);
        setBackendCategories([]);
      });

    return () => { active = false; };
  }, []);


  const chooseCategory = (category: (typeof popularCategories)[number]) => {
    const backendCategory = backendCategories.find(
      (item) => item.slug === category.slug,
    );

    const next = new URLSearchParams();

    next.set('q', category.name);
    next.set('page', '1');

    if (backendCategory) {
      next.set('categoryId', backendCategory.id);
    }

    navigate(`/customer/search/results?${next.toString()}`);


  };

  const choosePrompt = (prompt: string) => {
    c.setDraft(prompt);
    setSelectedCategory('');
    setError('');
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); send(c.draft); };
  const hasConversation = Boolean(rawId || c.conversation || c.phase !== 'empty');
  const busy = ['loading', 'sending', 'processing'].includes(c.phase);
  useEffect(() => {
    if (wasBusy.current && !busy && (document.activeElement === document.body || document.activeElement === composer.current)) {
      composer.current?.focus({ preventScroll: true });
    }
    wasBusy.current = busy;
  }, [busy]);

  return <main className="search-page">
    <div className="search-shell">
      <section className="search-hero" aria-labelledby="search-title">
        <div className="search-hero-copy">
          <p className="search-eyebrow">{t('search.home.eyebrow')}</p>
          <h1 id="search-title">{t('search.home.title')}</h1>
          <p>{t('search.home.intro')}</p>
        </div>
        <div className="search-hero-note">
          <span aria-hidden="true">01</span>
          <div><strong>{t('search.home.noteTitle')}</strong><p>{t('search.home.noteBody')}</p></div>
        </div>
      </section>

      <section className="search-panel" aria-label={t('search.home.panelLabel')}>
        <form className="search-form" onSubmit={submitSearch} noValidate>
          <label className="search-field-label" htmlFor="service-search">{hasConversation ? "Your service request or reply" : t('search.home.fieldLabel')}</label>
          <div className={`search-input-row${error ? ' search-input-row--error' : ''}`}>
            <SearchIcon />
            <input
              ref={composer}
              id="service-search"
              value={c.draft}
              onChange={(event) => { c.setDraft(event.target.value); setError(''); }}
              maxLength={2000}
              disabled={busy || invalidId || c.freshness === 'unconfirmed'}
              onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }}
              placeholder={t('search.home.placeholder')}
              autoComplete="off"
              aria-describedby={error ? 'search-error' : 'search-hint'}
              aria-invalid={Boolean(error)}
            />
            <button type="submit" disabled={invalidId || !c.canSend || !pricingReadiness.ready}>{hasConversation ? 'Send reply' : t('search.common.search')}</button>
          </div>
          <p className="search-natural-hint" id="search-hint">{hasConversation ? 'Reply here to continue the same AI V3 conversation.' : 'Describe your service need to start an AI V3 conversation here.'} {c.draft.length} / 2,000</p>
          {pricingReadiness.required && !pricingReadiness.ready && <p role={pricingReadiness.error?'alert':'status'}>
            {pricingReadiness.error?<>{pricingReadiness.error} <a href="/acceptance">Open test session</a></>:'Verifying Pricing test session…'}
          </p>}
          {pricingCapability?.enabled && <p role="status">{pricingCapability.environment === 'synthetic_development_only'
            ? 'Synthetic Pricing available in this V3 conversation. No real-market acceptance.'
            : 'Provider-listed price comparison is available in this conversation.'}</p>}
          {error ? <p className="search-error" id="search-error" role="alert">{userMessageText(error)}</p> : null}
          {objective && <section aria-label="Service objective">
            <p>Current objective: {objective.description}</p>
            <p>Normal replies add details. To replace this objective, enter a full service request in the Search box (500 characters or fewer), then review it. Confirm the service location if asked.</p>
            <button type="button" className="secondary-action" disabled={!c.canSend || !c.draft.trim() || c.draft.trim().length > 500}
              onClick={() => { if (c.conversation) setObjectiveConfirmation({ conversationId: c.conversation.id,
                revision: c.conversation.state_revision, needId: objective.id, previous: objective.description, text: c.draft.trim() }); }}>
              Review objective replacement
            </button>
            {objectiveConfirmation && confirmationCurrent && <section role="dialog" aria-label="Confirm objective replacement">
              <p>Replace “{objectiveConfirmation.previous}” with “{objectiveConfirmation.text}”?</p>
              <button type="button" onClick={() => send(objectiveConfirmation.text, objectiveConfirmation)}>Confirm replacement and send</button>
              <button type="button" onClick={() => setObjectiveConfirmation(null)}>Keep current objective</button>
            </section>}
          </section>}

          <div className="search-location-row">
            <div className="search-location-field">
              <span>
                <LocationIcon />
                Service location
              </span>
              <LocationAutocomplete id="home-search-location" ariaLabel={t('search.home.locationAria')} value={selectedLocation} onChange={location => { setSelectedLocation(location); setInputVersions(current => ({ ...current, location: current.location + 1 })); setError(''); }} />
            </div>
            <label className="search-location-field">
              <span>Search radius (manual browse)</span>
              <select value={radiusKm} disabled={!hasLocation} onChange={(event) => setRadiusKm(event.target.value)}>
                <option value="5">{t('search.common.withinKm', { km: 5 })}</option>
                <option value="10">{t('search.common.withinKm', { km: 10 })}</option>
                <option value="20">{t('search.common.withinKm', { km: 20 })}</option>
                <option value="50">{t('search.common.withinKm', { km: 50 })}</option>
              </select>
            </label>
          </div>
          <p className="search-natural-hint" role="status">{{
            none: 'Choose a service location from the suggestions.',
            selected: 'The selected location will accompany your next AI message.',
            notIncluded: 'Reselect a suggestion to include a location in your next AI message.',
            sent: 'The selected location was sent but is not saved yet. Use it again or choose another suggestion.',
            saved: 'The selected location is saved for this conversation.',
          }[locationStage]} Locations use approximate area-centre precision; radius applies to manual browsing. Describe any change to your saved service destination in your reply.</p>
          {askingLocation && <section aria-label="Location needed">
            <p>The assistant still needs the service location.{selectedLocation ? '' : ' Choose a location above, then send your reply.'}</p>
            {selectedLocation && <button type="button" className="secondary-action" disabled={!c.canSend}
              onClick={() => { void confirmSelectedLocation(); }}>Use selected location: {selectedLocation.label}</button>}
          </section>}
          <details className="search-schedule">
            <summary>Optional service schedule</summary>
            <div className="search-schedule-fields">
              <label>Requested date<input type="date" value={schedule.date} onChange={e => updateSchedule('date', e.target.value)} /></label>
              <label>Requested start time<input type="time" value={schedule.start} onChange={e => updateSchedule('start', e.target.value)} /></label>
              <label>Requested end time<input type="time" value={schedule.end} onChange={e => updateSchedule('end', e.target.value)} /></label>
              <label>Service timezone<select value={schedule.timezone} onChange={e => updateSchedule('timezone', e.target.value)}>
                <option value="">Choose a timezone</option>
                {[...new Set(['UTC', ...providerTimezoneOptions])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
              </select></label>
            </div>
            <p>Complete all four fields to include a schedule. Edit the complete interval to change it. Empty fields do not clear a saved schedule.</p>
          </details>
          <p className="search-natural-hint">Form values are drafts. Only saved service details show what the conversation currently contains. Edit a field or explicitly include its displayed draft to send it again.</p>
          {(failedLocationDraft || failedScheduleDraft) && <section aria-label="Unconfirmed service drafts">
            <p role="status">The turn that received {failedLocationDraft && failedScheduleDraft ? 'these location and schedule selections' : failedLocationDraft ? 'this location selection' : 'this schedule selection'} did not complete. These form values are drafts, not confirmation of your saved service details.</p>
          </section>}
          <div className="search-inline-actions">
            {selectedLocation && !locationDirty && !locationSaved && inputReceipts.location && <button type="button" className="secondary-action" disabled={!c.canSend} onClick={() => setInputVersions(current => ({ ...current, location: current.location + 1 }))}>Include selected location in next message</button>}
            {schedule.date && schedule.start && schedule.end && schedule.timezone && !scheduleDirty && inputReceipts.schedule && <button type="button" className="secondary-action" disabled={!c.canSend} onClick={() => setInputVersions(current => ({ ...current, schedule: current.schedule + 1 }))}>Include displayed schedule in next message</button>}
          </div>
          {savedTask && <section aria-label="Saved service details">
            <h3>Saved service details</h3>
            {savedTask.metadata.location_authority?.status !== 'active' && <p>Service location needs confirmation before provider actions are available.</p>}
            <p>From the last complete conversation read.{c.freshness !== 'confirmed' || ['loading', 'sending', 'processing', 'uncertain'].includes(c.phase) ? ' Recheck the conversation to confirm the latest values.' : ''}</p>
            <p>Location: {savedLocation
              ? [savedLocation.district, savedLocation.city, savedLocation.country_code].filter(Boolean).join(', ') || `${savedLocation.latitude}, ${savedLocation.longitude}`
              : 'Not set'}</p>
            <p>Schedule: {savedTask.starts_at && savedTask.ends_at
              ? <><time dateTime={savedTask.starts_at}>{savedTime(savedTask.starts_at)}</time> – <time dateTime={savedTask.ends_at}>{savedTime(savedTask.ends_at)}</time> ({savedTask.timezone ?? 'timezone not set'})</>
              : 'Not set'}</p>
          </section>}
        </form>
        {invalidId && <p role="alert">This conversation link is invalid. Start a new search to continue.</p>}
        <div className="search-inline-actions">
          {hasConversation && <button type="button" className="secondary-action" onClick={reset}>New search</button>}
          {c.conversation && <button type="button" className="secondary-action" disabled={busy || c.phase === 'uncertain'} onClick={async () => { if (await c.remove()) reset(); }}>Delete conversation</button>}
          <button type="button" className="secondary-action" onClick={browse}>Browse services manually</button>
        </div>
        <p className="search-natural-hint">Manual browsing opens the existing marketplace Search Results, separate from AI V3.</p>
        {hasConversation && !invalidId && <AiConversationHistory controller={{...c,canSend:c.canSend&&pricingReadiness.ready,canRetry:c.canRetry&&pricingReadiness.ready}} onDetails={openDetails} onAnswer={send} browseAction={<></>}
          onPackage={pricingCapability?.enabled ? id => send('Compare this service price with comparable local listings.', undefined, { package_id: id }) : undefined} />}

      </section>

      <section className="search-section" aria-labelledby="popular-categories-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">{t('search.home.browseEyebrow')}</p>
            <h2 id="popular-categories-title">{t('search.home.categoriesTitle')}</h2>
          </div>

          <div className="search-results-breadcrumb">
            <Link to="/customer/search/results?page=1">
              {t('search.home.viewAll')}
            </Link>
          </div>


        </div>

        <div className="search-category-grid">
          {popularCategories.map((category) => <button
            className={`search-category-card${selectedCategory === category.slug ? ' search-category-card--selected' : ''}`}
            type="button"
            key={category.slug}
            onClick={() => chooseCategory(category)}
            aria-pressed={selectedCategory === category.slug}
          >
            <span className={`search-category-visual search-category-visual--${category.tone}`} aria-hidden="true">{category.mark}</span>
            <span className="search-category-copy"><strong>{categoryLabel(category.name, category.slug)}</strong><small>{t(`search.home.categoryDescriptions.${category.descriptionKey}`)}</small></span>
            <span className="search-category-arrow" aria-hidden="true">→</span>
          </button>)}
        </div>
      </section>

      <section className="search-section search-prompt-section" aria-labelledby="quick-prompts-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">{t('search.home.promptsEyebrow')}</p><h2 id="quick-prompts-title">{t('search.home.promptsTitle')}</h2></div>
          <p>{t('search.home.promptsIntro')}</p>
        </div>
        <div className="search-prompt-list">
          {quickPrompts.map((prompt) => <button type="button" key={prompt.labelKey} disabled={busy} onClick={() => choosePrompt(prompt.query)}>{t(prompt.labelKey)}<span aria-hidden="true">↗</span></button>)}
        </div>
      </section>
    </div>
    {selected && currentSelection && c.canSend && selected.conversationId === c.conversation?.id && (!rawId || rawId === selected.conversationId) && <ServiceDetailModal
      key={`${selected.conversationId}:${selected.recommendation.service_id}`}
      service={toServicePresentation(selected.recommendation)} locations={locations} locationsStatus={locationsStatus} onClose={closeDetails} />}
  </main>;
}

export function SearchPage() {
  const { user } = useAuth();
  return <SearchWorkspace key={user?.id ?? 'signed-out'} />;
}
