import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AiV3RecommendationCard, AiV3RecommendationList, toServicePresentation } from './AiV3RecommendationCard';
import { recommendation } from '../../test/aiV3Fixtures';
afterEach(cleanup);
it('passes only the optional provider description verbatim to the shared presentation', () => {
  const r = recommendation(); const before = toServicePresentation(r);
  expect(before).not.toHaveProperty('description');
  r.service.description = '  Provider-reported repair scope.\nPlease request a quote.  ';
  const after = toServicePresentation(r);
  expect(after).toEqual({ ...before, description: r.service.description });
  expect(after.description).not.toBe(r.rationales[0].text);
});
it('preserves exact array order including reversal and server rank without sorting', () => {
  const cards = [recommendation('Zed',2),recommendation('Ada',1), recommendation('Bee',3),recommendation('Dee',4),recommendation('Eve',5)];
  const view = render(<AiV3RecommendationList recommendations={cards} onDetails={vi.fn()} />);
  const names = () => screen.getAllByRole('article').map(a => a.getAttribute('aria-label'));
  expect(names()).toEqual(cards.map(r=>`${r.business_name}: ${r.service.title}`));
  expect(within(screen.getAllByRole('article')[0]).getByText('Option 2')).toBeInTheDocument();
  view.rerender(<AiV3RecommendationList recommendations={[...cards].reverse()} onDetails={vi.fn()} />);
  expect(names()).toEqual([...cards].reverse().map(r=>`${r.business_name}: ${r.service.title}`));
});
it('renders public facts, exact large price, rationales, caveats and freshness without internal IDs', async () => {
  const r = recommendation(); render(<AiV3RecommendationCard recommendation={r} onDetails={vi.fn()} />);
  // The provider leads the card; the service name follows it.
  expect(screen.getByRole('heading', { name: r.business_name })).toBeInTheDocument();
  expect(screen.getByText(r.service.title)).toBeInTheDocument(); expect(screen.getByText('No ratings yet')).toBeInTheDocument();
  expect(screen.getByText('₺9,007,199,254,740,993.01')).toBeInTheDocument();
  expect(screen.getByText(r.rationales[0].text)).toBeInTheDocument();
  // Match facts are one click away; evidence and limitations have their own disclosure.
  expect(screen.queryByText('Distance to service-area centre')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Why this match?' }));
  expect(screen.getByRole('button', { name: 'Hide match details' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Distance to service-area centre')).toBeInTheDocument();
  await userEvent.click(screen.getByText('Evidence and limitations'));
  expect(screen.getByText(r.caveats[0].message)).toBeInTheDocument();
  expect(screen.getByText(/Schedule overlap — confirm with provider/)).toBeInTheDocument(); expect(screen.getByText(/No slot is reserved/)).toBeInTheDocument();
  expect(screen.getByLabelText('Listing freshness')).toBeInTheDocument(); expect(screen.queryByText(r.evidence_ids[0])).not.toBeInTheDocument();
  expect(screen.queryByText(/confidence|score|guaranteed booking|Available$/i)).not.toBeInTheDocument();
});
it('preserves unknown ratings, availability and missing description in the shared contract', () => {
  const r = { ...recommendation(), rating: { ...recommendation().rating, count: 2, average: null }, availability: null };
  render(<AiV3RecommendationCard recommendation={r} onDetails={vi.fn()} />);
  expect(screen.getByText('Rating unavailable')).toBeInTheDocument(); expect(screen.queryByText('Schedule overlap — confirm with provider')).not.toBeInTheDocument();
  const presentation = toServicePresentation(r); expect(presentation.description).toBeUndefined(); expect(presentation.ratingAverage).toBeNull();
  expect(presentation.priceMinor).toBe('900719925474099301'); expect(presentation).not.toHaveProperty('finalScore');
});
it('renders aggregate rating honestly and only opens detail on an explicit click', async () => {
  const r = recommendation(); r.rating = { average: 4.2, count: 8, label: 'Aggregate listing rating' };
  const details = vi.fn(); render(<AiV3RecommendationCard recommendation={r} onDetails={details} />);
  expect(screen.getByText(/4\.2 \/ 5 \(8 ratings\)/)).toBeInTheDocument(); expect(details).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'View current service' })); expect(details).toHaveBeenCalledWith(r);
});
