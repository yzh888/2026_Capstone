import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { HelpCenterPage } from './HelpCenterPage';
import {
  faqs as mobileFaqs,
  guides as mobileGuides,
} from '../../../mobile/src/content/help';
import { faqs, guides } from '../content/help';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
function mount(path = '/help', faqOnly = false) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HelpCenterPage faqOnly={faqOnly} />
    </MemoryRouter>,
  );
}
it('provides role guides, a category deep link and a recoverable empty search', async () => {
  const user = userEvent.setup();
  mount('/help?category=providers');
  expect(
    screen.getByRole('heading', { name: 'Customer guide' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Provider guide' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('3 questions found');
  await user.type(screen.getByRole('searchbox'), 'nonexistent topic');
  expect(screen.getByText('No matching questions')).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Clear search and filters' }),
  );
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.getByRole('status')).toHaveTextContent('10 questions found');
});
it('does not present a fake submission action when support is unconfigured', () => {
  vi.stubEnv('VITE_SUPPORT_EMAIL', '');
  vi.stubEnv('VITE_SUPPORT_URL', '');
  mount();
  expect(
    screen.getByText(/Direct support is not available yet/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /submit/i }),
  ).not.toBeInTheDocument();
});
it('uses the configured support channel and keeps FAQ schema aligned with visible questions', () => {
  vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@example.test');
  const { container } = mount('/faq?category=providers', true);
  expect(
    screen.getByRole('link', { name: 'Contact Support →' }),
  ).toHaveAttribute('href', 'mailto:help@example.test');
  const schema = JSON.parse(
    container.querySelector('script[type="application/ld+json"]')!.textContent!,
  );
  expect(schema.mainEntity).toHaveLength(3);
  expect(schema.mainEntity.map((item: { name: string }) => item.name)).toEqual(
    [...container.querySelectorAll('summary')].map((node) => node.textContent),
  );
});
it('keeps web and mobile help content aligned', () => {
  expect(mobileFaqs).toEqual(faqs);
  expect(mobileGuides).toEqual(guides);
});
it('removes FAQ markup for an empty search and restores it after clearing', async () => {
  const { container } = mount('/faq', true);
  await userEvent.type(screen.getByRole('searchbox'), 'no-such-topic');
  expect(screen.getByText('No matching questions')).toBeInTheDocument();
  expect(
    container.querySelector('script[type="application/ld+json"]'),
  ).toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: 'Clear search and filters' }),
  );
  expect(
    JSON.parse(
      container.querySelector('script[type="application/ld+json"]')!
        .textContent!,
    ).mainEntity,
  ).toHaveLength(10);
});
