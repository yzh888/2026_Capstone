import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { HelpCenterPage } from './HelpCenterPage';
import {
  faqs as mobileFaqs,
  guides as mobileGuides,
} from '../../../mobile/src/content/help';
import { faqs, guides, helpCategories } from '../content/help';
import i18n from '../i18n';
import enHelp from '../locales/en/help.json';

afterEach(async () => {
  cleanup();
  vi.unstubAllEnvs();
  await i18n.changeLanguage('en');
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
it('keeps the English help text equal to the shared help content', () => {
  for (const item of faqs) {
    expect(enHelp.faqs[item.id as keyof typeof enHelp.faqs]).toEqual({ question: item.question, answer: item.answer });
  }
  for (const guide of guides) {
    const text = enHelp.guides[guide.id as keyof typeof enHelp.guides];
    expect(text.title).toBe(guide.title);
    expect(Object.values(text.steps)).toEqual(guide.steps);
  }
  for (const category of helpCategories) {
    expect(enHelp.categories[category.id]).toBe(category.label);
  }
});
it('shows the Help Center in Turkish and searches the Turkish questions', async () => {
  const user = userEvent.setup();
  vi.stubEnv('VITE_SUPPORT_EMAIL', '');
  vi.stubEnv('VITE_SUPPORT_URL', '');
  await i18n.changeLanguage('tr');
  mount();
  expect(screen.getByRole('heading', { level: 1, name: 'Size nasıl yardımcı olabiliriz?' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Müşteri rehberi' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Hizmet sağlayıcılar için' })).toBeInTheDocument();
  expect(screen.getByText(/Doğrudan destek henüz kullanılamıyor/)).toBeInTheDocument();
  await user.type(screen.getByRole('searchbox', { name: 'Sorularda ara' }), 'giriş yapamıyorsam');
  expect(screen.getByRole('status')).toHaveTextContent('1 soru bulundu');
  expect(screen.getByText('Giriş yapamıyorsam ne yapmalıyım?')).toBeInTheDocument();
});
it('keeps the search text and category when the language changes', async () => {
  const user = userEvent.setup();
  mount('/help?category=account');
  await user.type(screen.getByRole('searchbox'), 'sign');
  expect(screen.getByText('What should I do if I cannot sign in?')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('searchbox')).toHaveValue('sign');
  expect(screen.getByRole('button', { name: 'Hesap ve erişim' })).toHaveAttribute('aria-pressed', 'true');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');
  expect(screen.getByText('What should I do if I cannot sign in?')).toBeInTheDocument();
});
it('matches Turkish İ and I by Turkish case rules', async () => {
  const user = userEvent.setup();
  await i18n.changeLanguage('tr');
  mount();
  const search = screen.getByRole('searchbox', { name: 'Sorularda ara' });
  await user.type(search, 'işlerim');
  expect(screen.getByRole('status')).toHaveTextContent('2 soru bulundu');
  expect(screen.getByText('Müşteri taleplerine nasıl yanıt veririm?')).toBeInTheDocument();
  await user.clear(search);
  await user.type(search, 'NASIL');
  expect(screen.getByRole('status')).toHaveTextContent('4 soru bulundu');
  expect(screen.getByText('Nasıl başlarım?')).toBeInTheDocument();
  expect(search).toHaveValue('NASIL');
});
it('keeps English search case-insensitive within a category', async () => {
  const user = userEvent.setup();
  mount('/help?category=account');
  await user.type(screen.getByRole('searchbox'), 'SIGN IN');
  expect(screen.getByRole('status')).toHaveTextContent('1 question found');
  expect(screen.getByText('What should I do if I cannot sign in?')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Troubleshooting' }));
  expect(screen.getByRole('status')).toHaveTextContent('1 question found');
  expect(screen.getByText('What if a page fails to load or my connection drops?')).toBeInTheDocument();
  expect(screen.getByRole('searchbox')).toHaveValue('SIGN IN');
});
