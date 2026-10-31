import { apiClient, currentApiAccountId } from '../client';
import { providerApi } from '../provider';

jest.mock('../client', () => ({ apiClient: { get: jest.fn() }, currentApiAccountId: jest.fn() }));

const provider = { id: 'provider-a', userId: 'account-a' };
const pagination = { page: 1, limit: 50, total: 82, totalPages: 2 };
function respond(path: string) {
  if (path === '/providers/me') return { provider };
  if (path === '/services') return { services: [], pagination };
  if (path.endsWith('/service-areas')) return { serviceAreas: [] };
  if (path.endsWith('/availability')) return { availability: [] };
  if (path === '/categories') return { categories: [] };
  if (path.endsWith('/portfolio')) return { items: [] };
  if (path.endsWith('/credentials')) return { credentials: [] };
  throw new Error(`Unexpected endpoint: ${path}`);
}

beforeEach(() => {
  jest.resetAllMocks();
  providerApi.invalidate();
  jest.mocked(currentApiAccountId).mockReturnValue('account-a');
  jest.mocked(apiClient.get).mockImplementation(async path => respond(path) as never);
});

it('keeps pagination and reuses the account cache without reading the retired location list', async () => {
  const workspace = await providerApi.workspace();
  expect(workspace.servicesPagination).toEqual(pagination);
  expect(jest.mocked(apiClient.get).mock.calls.filter(([path]) => path === '/services').map(([, options]) => options?.query?.status)).toEqual(['active', 'draft', 'inactive']);
  expect(workspace).not.toHaveProperty('locations');
  expect(apiClient.get).not.toHaveBeenCalledWith('/locations', expect.anything());
  const reads = jest.mocked(apiClient.get).mock.calls.length;
  expect(await providerApi.workspace()).toBe(workspace);
  expect(apiClient.get).toHaveBeenCalledTimes(reads);
});

it('rejects a provider belonging to another account before reading their records', async () => {
  jest.mocked(currentApiAccountId).mockReturnValue('account-b');
  await expect(providerApi.workspace()).rejects.toThrow('signed-in provider changed');
  expect(apiClient.get).toHaveBeenCalledTimes(1);
});

it('does not cache records returned after switching accounts', async () => {
  let release!: (value: unknown) => void;
  const servicesPending = new Promise(resolve => { release = resolve; });
  jest.mocked(apiClient.get).mockImplementation(path => path === '/services'
    ? servicesPending as never
    : Promise.resolve(respond(path)) as never);
  const pending = providerApi.workspace();
  const rejected = expect(pending).rejects.toThrow('signed-in provider changed');
  await Promise.resolve();
  jest.mocked(currentApiAccountId).mockReturnValue('account-b');
  release({ services: [], pagination });
  await rejected;
  jest.mocked(currentApiAccountId).mockReturnValue('account-a');
  jest.mocked(apiClient.get).mockImplementation(async path => respond(path) as never);
  await providerApi.workspace();
  expect(jest.mocked(apiClient.get).mock.calls.filter(([path]) => path === '/providers/me')).toHaveLength(2);
});
