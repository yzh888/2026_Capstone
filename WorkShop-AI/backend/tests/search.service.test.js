jest.mock('../src/repositories/search.repository');
jest.mock('../src/services/nlp-search.service');

const searchRepository = require('../src/repositories/search.repository');
const { parseSearchText } = require('../src/services/nlp-search.service');
const { search } = require('../src/services/search.service');

function fakeRepositoryResult(items = []) {
  return { items, total: items.length };
}

beforeEach(() => {
  searchRepository.search.mockReset();
  parseSearchText.mockReset();
  // Safe default so a test that doesn't care about parsed values (e.g. just
  // checking the repository was called) never runs against an undefined
  // mock return. Tests that do care override this with their own mockReturnValue.
  parseSearchText.mockReturnValue({ availableOn: undefined, availableTime: undefined, keywords: '' });
});

describe('search service', () => {
  test('does not call the NL parser when q is empty', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());

    await search({ page: 1, limit: 20, sort: 'newest' });

    expect(parseSearchText).not.toHaveBeenCalled();
    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ q: undefined, availableOn: undefined, availableTime: undefined }),
    );
  });

  test('merges values inferred from q into the filters sent to the repository', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ availableOn: '2024-06-11', availableTime: '09:00', keywords: 'locksmith' });

    await search({ page: 1, limit: 20, sort: 'newest', q: 'tomorrow morning locksmith' });

    expect(parseSearchText).toHaveBeenCalledWith('tomorrow morning locksmith');
    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ availableOn: '2024-06-11', availableTime: '09:00', q: 'locksmith' }),
    );
  });

  test('an explicit availableOn takes priority over a date inferred from q', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ availableOn: '2024-06-11', availableTime: undefined, keywords: 'electrician' });

    const filters = {
      page: 1, limit: 20, sort: 'newest', q: 'tomorrow electrician', availableOn: '2099-01-01',
    };
    await search(filters);

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ availableOn: '2099-01-01' }),
    );
  });

  test('an explicit availableTime takes priority over a time inferred from q', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ availableOn: '2024-06-10', availableTime: '18:00', keywords: 'electrician' });

    const filters = {
      page: 1, limit: 20, sort: 'newest', q: 'this evening electrician', availableTime: '11:30',
    };
    await search(filters);

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ availableTime: '11:30' }),
    );
  });

  test('drops q entirely when the parser consumes every word', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ availableOn: '2024-06-11', availableTime: '09:00', keywords: '' });

    await search({ page: 1, limit: 20, sort: 'newest', q: 'tomorrow morning' });

    expect(searchRepository.search).toHaveBeenCalledWith(expect.objectContaining({ q: undefined }));
  });

  test('returns the repository items and pagination metadata', async () => {
    const items = [{ serviceId: 'svc-1' }, { serviceId: 'svc-2' }];
    searchRepository.search.mockResolvedValue({ items, total: 2 });

    const response = await search({ page: 1, limit: 20, sort: 'newest' });

    expect(response.results).toBe(items);
    expect(response.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
  });

  test('calls the repository exactly once per search', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    await search({ page: 1, limit: 20, sort: 'newest', q: 'plumber' });

    expect(searchRepository.search).toHaveBeenCalledTimes(1);
  });
});

describe('search service natural-language intent', () => {
  test('infers a categorySlug from q and passes it to the repository', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ categorySlug: 'plumbing', keywords: '' });

    await search({ page: 1, limit: 20, q: 'plumber' });

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ categorySlug: 'plumbing' }),
    );
  });

  test('an explicit categoryId overrides an inferred categorySlug', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ categorySlug: 'plumbing', keywords: '' });

    await search({ page: 1, limit: 20, q: 'plumber', categoryId: 'cat-electrician-uuid' });

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'cat-electrician-uuid', categorySlug: undefined }),
    );
  });

  test('"near me" with coordinates infers sort=distance_asc and keeps the coordinates', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ nearMe: true, keywords: '' });

    await search({ page: 1, limit: 20, q: 'electrician near me', lat: -33.87, lng: 151.2 });

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'distance_asc', lat: -33.87, lng: 151.2 }),
    );
  });

  test('"near me" without coordinates rejects with a LOCATION_REQUIRED error instead of guessing', async () => {
    parseSearchText.mockReturnValue({ nearMe: true, keywords: '' });

    await expect(search({ page: 1, limit: 20, q: 'electrician near me' }))
      .rejects.toMatchObject({ statusCode: 400, code: 'LOCATION_REQUIRED' });

    expect(searchRepository.search).not.toHaveBeenCalled();
  });

  test('"affordable" infers sort=price_asc when no explicit sort is given', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ sort: 'price_asc', keywords: '' });

    await search({ page: 1, limit: 20, q: 'affordable plumber' });

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'price_asc' }),
    );
  });

  test('an explicit sort overrides both "affordable" and "near me" inference', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());
    parseSearchText.mockReturnValue({ sort: 'price_asc', nearMe: true, keywords: '' });

    await search({
      page: 1, limit: 20, q: 'affordable electrician near me', lat: -33.87, lng: 151.2, sort: 'rating_desc',
    });

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'rating_desc' }),
    );
  });

  test('defaults to sort=newest when nothing is explicit or inferred', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());

    await search({ page: 1, limit: 20 });

    expect(searchRepository.search).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'newest' }),
    );
  });

  test('the three Week 5 example sentences produce the expected effective filters', async () => {
    searchRepository.search.mockResolvedValue(fakeRepositoryResult());

    parseSearchText.mockReturnValueOnce({ categorySlug: 'electrician', nearMe: true, keywords: '' });
    await search({ page: 1, limit: 20, q: 'Electrician near me', lat: -33.87, lng: 151.2 });
    expect(searchRepository.search).toHaveBeenLastCalledWith(expect.objectContaining({
      categorySlug: 'electrician', sort: 'distance_asc', lat: -33.87, lng: 151.2,
    }));

    parseSearchText.mockReturnValueOnce({ categorySlug: 'home-appliance-repair', keywords: '' });
    await search({ page: 1, limit: 20, q: 'I need someone to repair my washing machine.' });
    expect(searchRepository.search).toHaveBeenLastCalledWith(expect.objectContaining({
      categorySlug: 'home-appliance-repair', q: undefined,
    }));

    parseSearchText.mockReturnValueOnce({
      categorySlug: 'plumbing', sort: 'price_asc', availableOn: '2024-06-11', availableTime: '09:00', keywords: '',
    });
    await search({ page: 1, limit: 20, q: 'I need an affordable plumber tomorrow morning.' });
    expect(searchRepository.search).toHaveBeenLastCalledWith(expect.objectContaining({
      categorySlug: 'plumbing', sort: 'price_asc', availableOn: '2024-06-11', availableTime: '09:00',
    }));
  });
});
