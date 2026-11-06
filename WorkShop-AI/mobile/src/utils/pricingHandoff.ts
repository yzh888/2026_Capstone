const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function canOfferPricingHandoff(canDecide: boolean, capabilityStatus: string) {
  return canDecide && capabilityStatus === 'available';
}

export function pricingHandoffRoute(quoteId: string, categoryId: string | null, locationId: string) {
  return {
    pathname: '/(tabs)/assistant' as const,
    params: { pricingQuoteId: quoteId, ...(categoryId ? { pricingCategoryId: categoryId } : {}), pricingLocationId: locationId },
  };
}

export function parsePricingHandoff(params: { pricingQuoteId?: string; pricingCategoryId?: string; pricingLocationId?: string }) {
  if (!params.pricingQuoteId || !params.pricingLocationId || !UUID.test(params.pricingQuoteId) || !UUID.test(params.pricingLocationId)
    || params.pricingCategoryId && !UUID.test(params.pricingCategoryId)) return null;
  return {
    key: `${params.pricingQuoteId}:${params.pricingCategoryId ?? ''}:${params.pricingLocationId}`,
    selection: { quote_id: params.pricingQuoteId } as const,
    context: { category_id: params.pricingCategoryId ?? null, location: { location_id: params.pricingLocationId, precision: 'area_centre' as const } },
  };
}
