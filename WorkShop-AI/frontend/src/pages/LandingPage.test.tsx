import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { LandingPage } from './LandingPage';

afterEach(async () => {
  cleanup();
  localStorage.clear();
  await i18n.changeLanguage('en');
});

describe('LandingPage', () => {
  it('shows English by default', () => {
    render(<MemoryRouter><LandingPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Find the right local professional for the job.' })).toBeInTheDocument();
    expect(screen.getByText('Air-conditioner Maintenance')).toBeInTheDocument();
  });

  it('switches to Turkish from the public header and remembers the choice', async () => {
    render(<MemoryRouter><LandingPage /></MemoryRouter>);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');

    expect(screen.getByRole('heading', { name: 'İşiniz için doğru yerel uzmanı bulun.' })).toBeInTheDocument();
    expect(screen.getByText('Klima Bakımı')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('tr');
    expect(localStorage.getItem('workshop-ai.language')).toBe('tr');
  });
});
