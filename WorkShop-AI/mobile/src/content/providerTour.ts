import i18n, { currentLanguage } from '../i18n';

const names = ['profile', 'services', 'hours', 'overview'] as const;
const targets = ['providerProfileLabel', 'providerServicesLabel', 'providerProfileLabel', 'providerDashboardLabel'] as const;

export function providerTourCopy(locale: string = currentLanguage()) {
  const t = i18n.getFixedT(locale);
  return {
    close: t('providerWorkspace.tour.close'),
    back: t('providerWorkspace.tour.back'),
    next: t('providerWorkspace.tour.next'),
    finish: t('providerWorkspace.tour.finish'),
    skip: t('providerWorkspace.tour.skip'),
    progress: (step: number) => t('providerWorkspace.tour.position', { current: step + 1, total: 4 }),
    steps: names.map((name, index) => ({
      target: t(`tabs.${targets[index]}`),
      location: t(`providerWorkspace.tour.native.${name}.location`),
      title: t(`providerWorkspace.tour.native.${name}.title`),
      description: t(`providerWorkspace.tour.native.${name}.description`),
      hint: name === 'hours' ? t('providerWorkspace.tour.native.hours.hint') : '',
    })),
  };
}
