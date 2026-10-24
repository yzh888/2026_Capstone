import { faqs, guides, helpCategories } from '../help';
import enHelp from '../../locales/en/help.json';
import trHelp from '../../locales/tr/help.json';
import i18n from '../../i18n';
import { filterFaqs, localizedFaqs } from '../../screens/HelpCenterScreen';

type FaqText = Record<string, { question: string; answer: string }>;
type GuideText = Record<string, { title: string; steps: Record<string, string> }>;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('help translations', () => {
  it('keeps the English locale text equal to content/help.ts', () => {
    const enFaqs = enHelp.faqs as FaqText;
    const enGuides = enHelp.guides as GuideText;
    for (const item of faqs) {
      expect(enFaqs[item.id]).toEqual({ question: item.question, answer: item.answer });
    }
    for (const guide of guides) {
      expect(enGuides[guide.id].title).toBe(guide.title);
      expect(Object.values(enGuides[guide.id].steps)).toEqual(guide.steps);
    }
    for (const category of helpCategories) {
      expect((enHelp.categories as Record<string, string>)[category.id]).toBe(category.label);
    }
    expect(Object.keys(enFaqs)).toEqual(faqs.map((item) => item.id));
  });

  it('has a Turkish entry for every FAQ, guide step and category', () => {
    const trFaqs = trHelp.faqs as FaqText;
    const trGuides = trHelp.guides as GuideText;
    for (const item of faqs) {
      expect(trFaqs[item.id].question.trim()).not.toBe('');
      expect(trFaqs[item.id].answer.trim()).not.toBe('');
    }
    for (const guide of guides) {
      expect(trGuides[guide.id].title.trim()).not.toBe('');
      expect(Object.keys(trGuides[guide.id].steps)).toHaveLength(guide.steps.length);
    }
    for (const category of helpCategories) {
      expect((trHelp.categories as Record<string, string>)[category.id]).toBeTruthy();
    }
  });
});

describe('help search', () => {
  it('searches the English text in English', () => {
    expect(filterFaqs(localizedFaqs(), 'quotes', 'all').map((item) => item.id)).toContain('request-quote');
    expect(filterFaqs(localizedFaqs(), '', 'providers')).toHaveLength(3);
  });

  it('searches the Turkish text with Turkish lower-casing', async () => {
    await i18n.changeLanguage('tr');
    // "İŞLERİM" only matches "İşlerim" when İ lower-cases to i (Turkish rules).
    expect(filterFaqs(localizedFaqs(), 'İŞLERİM', 'all').map((item) => item.id))
      .toEqual(['provider-jobs', 'provider-bookings']);
    // "GİRİŞ" (capital dotted İ) finds the sign-in question.
    expect(filterFaqs(localizedFaqs(), 'GİRİŞ YAPAMIYORSAM', 'all').map((item) => item.id)).toEqual(['sign-in']);
    // Capital I lower-cases to dotless ı: "BAĞLANTINIZI" -> "bağlantınızı".
    expect(filterFaqs(localizedFaqs(), 'BAĞLANTINIZI', 'troubleshooting').map((item) => item.id)).toEqual(['connection']);
    // English words no longer match once the text is Turkish.
    expect(filterFaqs(localizedFaqs(), 'How do I get started', 'all')).toHaveLength(0);
  });
});
