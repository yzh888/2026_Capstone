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
          selectionToken: 'token-bondi',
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

  it('shows only allowed result types and passes on the selected suggestion', async () => {
    vi.mocked(locationSuggestionsApi.list).mockResolvedValue({
      suggestions: [
        {
          placeId: 'geoapify-street', label: '1 George Street, Sydney NSW 2000, Australia',
          mainText: '1 George Street', secondaryText: 'Sydney NSW, Australia',
          latitude: -33.861, longitude: 151.208, resultType: 'building', selectionToken: 'token-street',
        },
        {
          placeId: 'geoapify-parramatta', label: 'Parramatta NSW 2150, Australia',
          mainText: 'Parramatta', secondaryText: 'New South Wales, Australia',
          latitude: -33.815, longitude: 151.001, resultType: 'suburb', selectionToken: 'token-parramatta',
        },
      ],
    });
    const onSelectSuggestion = vi.fn();

    render(
      <LocationAutocomplete
        id="location"
        ariaLabel="Location"
        value={null}
        onChange={vi.fn()}
        allowedResultTypes={['city', 'suburb']}
        onSelectSuggestion={onSelectSuggestion}
      />,
    );

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Parra' } });
    const option = await screen.findByRole('button', { name: /Parramatta New South Wales/i });
    expect(screen.queryByRole('button', { name: /George Street/i })).toBeNull();

    fireEvent.mouseDown(option);
    fireEvent.click(option);

    expect(onSelectSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({ placeId: 'geoapify-parramatta', selectionToken: 'token-parramatta' }),
    );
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