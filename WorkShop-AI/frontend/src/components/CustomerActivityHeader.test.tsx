import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { CustomerActivityHeader } from './CustomerActivityHeader';

afterEach(cleanup);

it.each([
  ['/customer/requests', 'Requests'],
  ['/customer/bookings', 'Bookings'],
])('links the activity tabs to existing routes from %s', (path, activeLabel) => {
  render(<MemoryRouter initialEntries={[path]}><CustomerActivityHeader /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'My Activity' })).toBeInTheDocument();
  expect(screen.getByText('Track your service requests and confirmed bookings.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Requests' })).toHaveAttribute('href', '/customer/requests');
  expect(screen.getByRole('link', { name: 'Bookings' })).toHaveAttribute('href', '/customer/bookings');
  expect(screen.getByRole('link', { name: activeLabel })).toHaveClass('active');
});
