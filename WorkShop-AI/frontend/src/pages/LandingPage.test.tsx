import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { LandingPage } from './LandingPage';

beforeEach(async () => {
  await i18n.changeLanguage('tr');
});

afterEach(() => cleanup());

describe('LandingPage', () => {
  it('marks its untranslated English content as English while the app language is Turkish', () => {
    render(<MemoryRouter><LandingPage /></MemoryRouter>);

    expect(document.documentElement.lang).toBe('tr');
    const heading = screen.getByRole('heading', { name: 'Find the right local professional for the job.' });
    expect(heading.closest('[lang]')).toHaveAttribute('lang', 'en');
  });
});
