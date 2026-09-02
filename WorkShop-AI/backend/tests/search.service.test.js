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
