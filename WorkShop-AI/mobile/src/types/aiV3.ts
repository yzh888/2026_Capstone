export type TurnStatus = 'processing' | 'completed' | 'failed' | 'interrupted';
export interface LocationAuthority { status: 'unconfirmed' | 'pending' | 'active'; revision: number }
export type TaskField = 'problem_description' | 'category_ids' | 'location_ref' | 'budget_min_minor' | 'budget_max_minor' | 'currency' | 'starts_at' | 'ends_at' | 'timezone' | 'urgency' | 'needs' | 'require_schedule_overlap' | 'verified_only';
export interface AiContext {
  objective_change?: { action: 'replace'; need_id: string; description: string };
  category_id?: string | null;
  location?: { location_id?: string | null; latitude?: number | null; longitude?: number | null; label?: string | null; precision: 'user_point' | 'area_centre' } | null;
  budget_min_minor?: number | null; budget_max_minor?: number | null; currency?: string | null;
  starts_at?: string | null; ends_at?: string | null; timezone?: string | null;
}
export interface CreateConversationInput { client_request_id: string; locale?: string | null; timezone?: string | null }
export type PricingSelection = { service_id: string } | { quote_id: string } | { package_id: string };
export interface PricingCapability { enabled: true; response_version: 'pricing-product-v2'; environment: 'synthetic_development_only' | 'approved_pilot' }
export type PricingCapabilityResult =
  | { status: 'available'; capability: PricingCapability }
  | { status: 'disabled' | 'not_admitted' | 'incompatible'; capability: null };
export interface SubmitMessageInput {
  client_request_id: string; expected_revision: number; text: string; context?: AiContext | null;
  pricing_selection?: PricingSelection; pricing_response_version?: 'pricing-product-v1' | 'pricing-product-v2';
}
export interface AiTaskState {
  problem_description: string | null; category_ids: string[]; location_ref: string | null;
  budget_min_minor: number | null; budget_max_minor: number | null; currency: string | null;
  starts_at: string | null; ends_at: string | null; timezone: string | null; urgency: 'low' | 'normal' | 'high' | null;
  needs: { id: string; description: string; importance: 'hard' | 'preference' }[];
  require_schedule_overlap: boolean; verified_only: boolean;
  source_refs: { field: TaskField; message_id: string; quote: string }[];
  metadata: {
    location_authority?: LocationAuthority;
    schema_version: 'ai-v3-task-v1'; revision: number; locale: string | null;
    field_status: Record<TaskField, 'unknown' | 'inferred' | 'user_confirmed'>;
    location: { ref: string; source: 'user_selected_coordinates' | 'database_location'; precision: 'user_point' | 'area_centre'; source_id: string | null; latitude: number; longitude: number; country_code: string | null; city: string | null; district: string | null } | null;
    pending_clarification: { assistant_message_id: string; missing_fields: TaskField[]; question: string } | null;
  };
}
export type CaveatCode = 'reference_price_only' | 'quote_required' | 'availability_not_reserved' | 'availability_unknown' | 'approximate_location' | 'distance_to_area_centre' | 'capability_provider_reported' | 'no_reviews' | 'incomplete_candidate_set' | 'facts_changed';
export interface Caveat { code: CaveatCode; message: string }
export type RationaleRelation = 'supports_need' | 'possible_fit' | 'tradeoff' | 'insufficient_evidence';
/** `facts` and `need_description` are optional template parameters; older stored responses carry only `text`. */
export interface AiRationale { need_id: string; relation: RationaleRelation; evidence_ids: string[]; text: string; facts?: { path: string; value: string }[]; need_description?: string }
export interface AiRecommendation {
  provider_id: string; service_id: string; rank: number; business_name: string; experience_years: number;
  verification_status: 'unverified' | 'pending' | 'verified';
  rating: { average: number | null; count: number; label: 'No ratings yet' | 'Aggregate listing rating' };
  /** Provider-reported listing description; older saved recommendation cards omit it. */
  service: { title: string; description?: string; category: { id: string; name: string; slug: string }; reference_price: { minor: string; currency: string; semantics: 'reference' } };
  coverage: { city: string; district: string | null; country_code: string; distance_km: number; radius_km: number; coverage: true; distance_basis: 'service_area_centre'; location_precision: 'user_point' | 'area_centre' };
  availability: { starts_at: string; ends_at: string; timezone: string; published_overlap_minutes: number; free_overlap_minutes: number; status: 'published_overlap' | 'no_overlap' | 'unknown'; reservation_guaranteed: false } | null;
  rationales: AiRationale[];
  caveats: Caveat[]; evidence_ids: string[]; observed_at: string; expires_at: string;
}
export interface TaskResponse {
  status: 'clarification' | 'out_of_scope' | 'unavailable';
  clarification: { question: string; missing_fields: TaskField[]; options: string[] } | null;
  message: string; next_action: 'answer_clarification' | 'manual_search'; task_revision: number;
  metadata: { prompt_version: string | null; schema_version: 'ai-v3-phase3-decision-v1'; location_authority?: LocationAuthority };
}
export interface GroundedResponse {
  status: 'recommendations' | 'no_match'; clarification: null; recommendations: AiRecommendation[];
  message: string; next_action: 'contact_provider' | 'manual_search'; task_revision: number;
  coverage: { basis: 'eligible_database_subset'; search_complete: boolean }; caveats: Caveat[];
  metadata: { prompt_version: string | null; schema_version: 'ai-v3-phase4-decision-v1'; location_authority?: LocationAuthority };
}
export interface PricingResponse {
  status: 'pricing_analysis'; clarification: null; message: string; next_action: 'review_price_reference' | 'manual_search'; task_revision: number;
  pricing: { schema_version: 'pricing-insight-public-v1a'; outcome: 'ok' | 'insufficient_data';
    statistics: { median_minor: string; lower_minor: string; upper_minor: string; interval_label: string } | null;
    reasons: string[]; limitations: { code: string; message: string }[]; computed_at: string; expires_at: string;
    context: unknown; data_source: unknown; accounting: unknown; freshness: unknown; method: unknown };
  metadata: { schema_version: 'ai-v3-pricing-response-v1a'; prompt_version: string; location_authority: LocationAuthority; validated_at: string };
  product_version?: 'pricing-product-v1' | 'pricing-product-v2';
  quotation?: { status?: 'not_requested' | 'cannot_compare' | 'compared'; message?: string | null; reason?: string;
    absolute_difference?: { numerator: string; denominator: string } | null; percentage_difference?: { numerator: string; denominator: string } | null;
    median_relation?: 'above' | 'below' | 'equal' | null; interval_position?: 'above' | 'below' | 'within' | null;
    comparison?: { status: 'not_requested' | 'cannot_compare' | 'compared'; reason?: string } };
  source?: { evidence_version: 'pricing-aggregate-evidence-v3'; catalogue_version: string; admitted_classes: ('provider_declared' | 'independently_verified')[] };
  scope_choice?: { status: 'confirmed' | 'required'; question: string | null; options: { id: string; label: string }[] };
  provider_price?: { status: 'not_requested' | 'unavailable' } | { status: 'available'; service_id: string; provider_id: string; amount_minor: string;
    currency: { code: string; fraction_digits: number; registry_version: string }; source_class: 'provider_declared' | 'independently_verified';
    confirmed_at: string; claim: 'current_provider_listing_not_paid_job_price' };
  analytics?: { schema_version: 'pricing-observed-analytics-v1'; population: 'synthetic_fixture' | 'marketplace_public_listings'; policy_version: string | null;
    history: { status: 'observed_changes' | 'insufficient_history' | 'unavailable'; periods: { start: string; end: string; provider_count: number;
      sample_count: number; median_minor: string; median_exact: { numerator: string; denominator: string } }[];
      change: { numerator: string; denominator: string } | null; claim: string };
    time: { status: string; timezone: 'UTC'; dynamic_surcharges: 'unsupported'; message: string };
    demand: { status: string; definition: string; timezone: 'UTC'; buckets: { start: string; end: string; count: number }[] };
    forecast: { status: string; method: string; start?: string; end?: string; predicted_count?: number; holdout_buckets?: number;
      mae?: { numerator: string; denominator: string }; naive_mae?: { numerator: string; denominator: string }; claim?: string } };
}
export type PublicResponse = TaskResponse | GroundedResponse | PricingResponse;
export interface AiConversation { id: string; state_revision: number; task_state: AiTaskState; created_at: string; updated_at: string }
export interface AiMessage {
  id: string; turn_id: string | null; sequence_no: string; role: 'user' | 'assistant'; text: string | null; response: PublicResponse | null;
  status: TurnStatus | null; error_code: string | null; created_at: string; finished_at: string | null; historical?: true; authoritative?: false;
}
export interface ConversationPage extends AiConversation { messages: AiMessage[]; next_cursor: string | null }
export interface TurnResult { conversation_id: string; turn_id: string; status: TurnStatus; error_code: string | null; response: PublicResponse | null }
