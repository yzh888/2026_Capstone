import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { regionCurrency } from '../../utils/currencies';
import { SearchActiveFilters, SearchFiltersSidebar } from './SearchFilters';

vi.mock('./LocationAutocomplete', () => ({ LocationAutocomplete: () => null }));

// The default currency follows the device region; tests pin it so they do not depend on the machine.
vi.mock('../../utils/currencies', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/currencies')>()),
  regionCurrency: vi.fn(() => 'TRY'),
}));

function renderSidebar(query: string) {
  const onChange = vi.fn();
  render(
    <SearchFiltersSidebar
      params={new URLSearchParams(query)}
      categories={[]}
      categoriesStatus="success"
      location={null}
      hasCoordinates={false}
      onLocationChange={vi.fn()}
      onChange={onChange}
      onClear={vi.fn()}
    />,
  );
  return onChange;
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.mocked(regionCurrency).mockReturnValue('TRY');
});

afterEach(() => {
  cleanup();
});

describe('SearchFiltersSidebar price currency', () => {
  it('defaults to the currency of the user region', () => {
    vi.mocked(regionCurrency).mockReturnValue('AUD');
    renderSidebar('');

    expect(screen.getByLabelText('Currency')).toHaveValue('AUD');
  });

  it('shows the stored amounts in the currency from the URL', () => {
    renderSidebar('minPrice=5000&maxPrice=1500&currency=JPY');

    expect(screen.getByLabelText('Currency')).toHaveValue('JPY');
    expect(screen.getByLabelText('Min price')).toHaveValue('5000');
  });

  it('applies the range in minor units together with the chosen currency', async () => {
    const onChange = renderSidebar('');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'AUD');
    await userEvent.type(screen.getByLabelText('Min price'), '50.5');
    await userEvent.type(screen.getByLabelText('Max price'), '90');
    await userEvent.click(screen.getByRole('button', { name: 'Apply price' }));

    expect(onChange).toHaveBeenCalledWith({ minPrice: '5050', maxPrice: '9000', currency: 'AUD' });
  });

  it('rejects decimals that a zero-decimal currency cannot hold', async () => {
    const onChange = renderSidebar('currency=JPY');
    await userEvent.type(screen.getByLabelText('Min price'), '10.5');
    await userEvent.click(screen.getByRole('button', { name: 'Apply price' }));

    expect(screen.getByRole('alert')).toHaveTextContent('no more decimal places than the currency allows');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SearchActiveFilters price chip', () => {
  it('formats the range in the selected currency', () => {
    render(
      <SearchActiveFilters
        params={new URLSearchParams('minPrice=5000&maxPrice=9000&currency=AUD')}
        categories={[]}
        hasCoordinates={false}
        onChange={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /A\$50\.00.A\$90\.00/ })).toBeInTheDocument();
  });
});
