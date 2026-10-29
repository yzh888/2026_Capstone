import { apiRequest } from './client';

export interface DemandCatalogue {
  categories: string[];
  regions: string[];
  supportedCategories: string[];
}

export interface DemandForecast {
  category: string;
  region: string | null;
  history: { date: string; actual: number }[];
  forecast: { date: string; predicted: number; low: number; high: number }[];
  model: { name: string; trainingEnd: string; source: string; isProxy: true; notice: string };
}

export const demandForecastApi = {
  catalogue: (signal?: AbortSignal) =>
    apiRequest<DemandCatalogue>('/ai-demand/catalogue', { signal }),
  forecast: (category: string, region: string, days: number, signal?: AbortSignal) => {
    const query = new URLSearchParams({ category, days: String(days) });
    if (region) query.set('region', region);
    return apiRequest<DemandForecast>(`/ai-demand?${query}`, { signal });
  },
};
