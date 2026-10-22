import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import i18n from '../i18n';
import { ServiceThumbnail } from './ServiceThumbnail';

afterEach(cleanup);

it('shows a service image when one is available', () => {
  render(<ServiceThumbnail imageUrl="/service-image.jpg" label="Plumbing repair" />);
  expect(screen.getByRole('img', { name: 'Plumbing repair service' })).toHaveAttribute('src', '/service-image.jpg');
});

it('uses the solid-colour placeholder when no image is available or loading fails', () => {
  const view = render(<ServiceThumbnail label="Plumbing repair" />);
  expect(screen.getByRole('img', { name: 'Plumbing repair service image unavailable' })).toBeInTheDocument();
  view.rerender(<ServiceThumbnail imageUrl="/broken.jpg" label="Plumbing repair" />);
  fireEvent.error(screen.getByRole('img', { name: 'Plumbing repair service' }));
  expect(screen.getByRole('img', { name: 'Plumbing repair service image unavailable' })).toBeInTheDocument();
});

it('describes the thumbnail in Turkish when the language is Turkish', async () => {
  await i18n.changeLanguage('tr');
  try {
    render(<ServiceThumbnail label="Tesisat onarımı" />);
    expect(screen.getByRole('img', { name: 'Tesisat onarımı hizmeti için görsel yok' })).toBeInTheDocument();
  } finally {
    await i18n.changeLanguage('en');
  }
});
