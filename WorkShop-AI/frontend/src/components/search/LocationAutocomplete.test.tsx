import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { locationSuggestionsApi } from '../../api/locationSuggestions';
import { LocationAutocomplete,} from './LocationAutocomplete';

vi.mock(
  '../../api/locationSuggestions',
  () => ({
    locationSuggestionsApi: {
      list: vi.fn(),
    },
  }),
);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('LocationAutocomplete', () => {
  it('does not request below 3 characters', async () => {
    render(
      <LocationAutocomplete
        id="location"
        ariaLabel="Location"
        value={null}
        onChange={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByRole('combobox'),
      {
        target: { value: 'Bo' },
      },
    );

    await new Promise((resolve) =>
      window.setTimeout(resolve, 350),
    );

    expect(
      locationSuggestionsApi.list,
    ).not.toHaveBeenCalled();
  });

  it('returns Geoapify coordinates after selection', async () => {
    vi.mocked(
      locationSuggestionsApi.list,
    ).mockResolvedValue({
      suggestions: [
        {
          placeId:
            'geoapify-place-1',
          label:
            'Bondi Junction NSW 2022, Australia',
          mainText:
            'Bondi Junction',
          secondaryText:
            'New South Wales, Australia',
          latitude: -33.891,
          longitude: 151.247,
          resultType: 'suburb',
        },
      ],
    });

    const onChange = vi.fn();

    render(
      <LocationAutocomplete
        id="location"
        ariaLabel="Location"
        value={null}
        onChange={onChange}
      />,
    );

    fireEvent.change(
      screen.getByRole('combobox'),
      {
        target: {
          value: 'Bondi',
        },
      },
    );

    const option =
      await screen.findByRole(
        'button',
        {
          name:
            /Bondi Junction New South Wales/i,
        },
      );

    fireEvent.mouseDown(option);
    fireEvent.click(option);

    await waitFor(() => {
      expect(onChange)
        .toHaveBeenCalledWith({
          placeId:
            'geoapify-place-1',
          label:
            'Bondi Junction NSW 2022, Australia',
          latitude: -33.891,
          longitude: 151.247,
        });
    });
  });

  it('clears stale coordinates when text changes', () => {
    const onChange = vi.fn();

    render(
      <LocationAutocomplete
        id="location"
        ariaLabel="Location"
        value={{
          label: 'Parramatta NSW',
          latitude: -33.815,
          longitude: 151.0011,
        }}
        onChange={onChange}
      />,
    );

    fireEvent.change(
      screen.getByRole('combobox'),
      {
        target: {
          value: 'Bondi',
        },
      },
    );

    expect(onChange)
      .toHaveBeenCalledWith(null);
  });
});