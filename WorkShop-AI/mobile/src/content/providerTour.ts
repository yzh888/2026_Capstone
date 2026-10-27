// English content follows the existing Mobile content modules (see help.ts).
export const providerTourCopy = {
  close: 'Close tour', back: 'Back', next: 'Next', finish: 'Finish', skip: 'Skip tour',
  progress: (step: number) => `Step ${step + 1} of 4`,
  steps: [
    { target: 'Provider profile', location: 'Profile', title: 'Your business profile', description: 'Find your business details, photos and certificates here.', hint: '' },
    { target: 'Provider services', location: 'Services', title: 'Your services', description: 'Create and update the services customers can discover.', hint: '' },
    { target: 'Provider profile', location: 'Profile → Availability', title: 'Your working hours', description: 'Set when you are available to provide services.', hint: 'Find Availability in Profile.' },
    { target: 'Provider dashboard', location: 'Dashboard', title: 'Your workspace overview', description: 'Return here for a quick view of your business.', hint: '' },
  ],
};
