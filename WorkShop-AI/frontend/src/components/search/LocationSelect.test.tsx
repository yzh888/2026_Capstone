import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useLocations } from '../../hooks/useLocations';
import { LocationSelect } from './LocationSelect';

vi.mock('../../hooks/useLocations', () => ({ useLocations: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('allows no location and returns coordinates when a suburb is selected', () => {
  vi.mocked(useLocations).mockReturnValue({
    status: 'success',
    locations: [],
    selectableLocations: [{
      id: 'parramatta',
      countryCode: 'AU',
      city: 'Sydney',
      district: 'Parramatta',
      address: null,
      latitude: -33.815,
      longitude: 151.0011,
    }],
  });
  const onChange = vi.fn();
  render(<LocationSelect id="location" value={null} onChange={onChange} />);

  expect(screen.getByRole('option', { name: /any location/i })).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'parramatta' } });
  expect(onChange).toHaveBeenCalledWith({
    label: 'Parramatta, Sydney',
    latitude: -33.815,
    longitude: 151.0011,
  });
});
