import { act, render } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '../AuthContext';
import { authApi } from '@/src/api/client';
import { cacheSearchResult, selectedComparisonServices, setComparisonSelection } from '@/src/utils/searchComparison';
jest.mock('@/src/api/client', () => ({authApi: {login: jest.fn(), logout: jest.fn()}, configureApiTokenStore: jest.fn()}));
jest.mock('@/src/storage/authStorage', () => ({readTokens: jest.fn(async () => null), writeTokens: jest.fn(), clearTokens: jest.fn()}));
let auth: ReturnType<typeof useAuth>;
function State() { auth = useAuth(); return null; }
it('clears selected services on account change and logout', async () => {
 (authApi.login as jest.Mock).mockResolvedValueOnce({user: {id: 'one'}, tokens: {accessToken: 'a'}}).mockResolvedValueOnce({user: {id: 'two'}, tokens: {accessToken: 'b'}});
 await render(<AuthProvider><State /></AuthProvider>);
 await act(async () => { await auth.login({email: 'one@test.example', password: 'test'}); });
 const select = () => {
  cacheSearchResult('page=1', {response: {results: [{serviceId: 'chosen'}]}} as any);
  setComparisonSelection('', ['chosen']);
  expect(selectedComparisonServices()).toHaveLength(1);
 };
 select();
 await act(async () => { await auth.login({email: 'two@test.example', password: 'test'}); });
 expect(selectedComparisonServices()).toEqual([]);
 select();
 await act(async () => { await auth.logout(); });
 expect(selectedComparisonServices()).toEqual([]);
});
