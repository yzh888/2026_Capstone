import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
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
