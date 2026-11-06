import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { clearApiCache, configureTokenStore } from '../api/client';
import { verificationDecision, type VerificationSubmission } from '../api/adminVerifications';
import App from '../App';
import i18n from '../i18n';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const id = '11111111-1111-4111-8111-111111111111', providerId = '22222222-2222-4222-8222-222222222222', credentialId = '33333333-3333-4333-8333-333333333333';
const base = '/api/v1/admin/provider-verifications';
export const submission: VerificationSubmission = {
  id, providerId, status: 'pending', submittedAt: '2026-10-25T01:00:00Z', reviewedByUserId: null, reviewerDisplayName: null, reviewedAt: null, reviewNote: null, rejectionReason: null,
  provider: { id: providerId, userId: 'owner', ownerDisplayName: 'Pat Provider', ownerEmail: 'pat@example.test', businessName: 'Bright Sparks', profileDescription: 'Electrical services', experienceYears: 5, verificationStatus: 'verified' },
  businessDetailsSource: 'submission_snapshot', snapshotCapturedAt: '2026-10-25T01:00:00Z',
  businessDetails: { entityType: 'individual', commercialStatus: 'non_merchant', legalName: 'Pat Example', tradeName: null, registeredBrandName: null, taxOffice: null, taxNumber: null, mersisNumber: null, kepAddress: null, registeredLocationId: providerId, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' },
  credentials: [{ id: credentialId, providerId, categoryId: null, credentialTypeCode: 'trade_licence', credentialName: 'Electrical licence', credentialNumber: 'LIC-101', issuer: 'State board', issueDate: '2025-01-01', expiryDate: '2027-01-01', verificationStatus: 'pending', verifiedAt: null, rejectionReason: null, originalFilename: 'licence.pdf', mimeType: 'application/pdf', sizeBytes: 24, createdAt: '2026-10-25T00:00:00Z', replacesCredential: { id: 'old-certificate', credentialTypeCode: 'trade_licence', credentialName: 'Old licence', verificationStatus: 'verified', originalFilename: 'old.pdf' } }],
};
const json = (value: unknown, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const responseError = (status: number, code: string, message = 'Review could not be completed.') => json({ error: { code, message } }, status);
let current: VerificationSubmission, queue: boolean, pages: number;
let handler: (path: string, options: RequestInit) => Promise<Response> | Response;
function requestPath(input: RequestInfo | URL) {
  const url = new URL(String(input), 'http://test');
  return `${url.pathname}${url.search}`;
}

const fetchMock = vi.fn(
  (
    input: RequestInfo | URL,
    options: RequestInit = {},
  ) => handler(requestPath(input), options),
);

function normal(path: string, options: RequestInit) {
  if (options.method === 'POST') {
    const body = JSON.parse(options.body as string); const status = body.decision === 'approve' ? 'verified' : 'rejected';
    current = { ...current, status, reviewNote: body.reviewNote || null, rejectionReason: body.rejectionReason || null, reviewedAt: '2026-10-27T03:00:00Z', reviewedByUserId: 'admin', reviewerDisplayName: 'Ada Admin', provider: { ...current.provider, verificationStatus: status }, credentials: current.credentials.map(c => ({ ...c, verificationStatus: status })) };
    return json({ submission: current });
  }
  if (path.endsWith('/file')) return new Response(new Blob(['Mock file'], { type: 'application/pdf' }), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="licence.pdf"' } });
  if (path === `/api/v1/admin/providers/${providerId}`) return json({ provider: { ...current.provider, businessName: 'Current business name', profileDescription: 'Current profile description', ratingAverage: 0, ratingCount: 0 } });
  if (path.startsWith(`/api/v1/providers/${providerId}/credentials?`)) return json({ credentials: [...current.credentials.map(c => ({ ...c, isPublic: false, updatedAt: c.createdAt })), { ...current.credentials[0], id: 'other', credentialName: 'Other certificate', verificationStatus: 'pending', originalFilename: null, isPublic: false }], pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } });
  if (path.startsWith(base + '?')) {
    const query = new URL(path, 'http://test').searchParams, status = query.get('status');
    const rows = queue && (!status || status === current.status) ? [current] : [];
    return json({ submissions: rows, pagination: { page: Number(query.get('page')), limit: Number(query.get('limit')), total: rows.length ? pages * Number(query.get('limit')) : 0, totalPages: rows.length ? pages : 0 } });
  }
  if (path === `${base}/${id}`) return json({ submission: current });
  throw new Error(`Unexpected mock request: ${path}`);
}
const requests = (method = 'GET') =>
  fetchMock.mock.calls
    .map(([path, options]) => [
      requestPath(path),
      options || {},
    ] as const)
    .filter(([, options]) =>
      (options.method || 'GET') === method);
const lists = () => requests().filter(([path]) => path.startsWith(base + '?'));
const details = () => requests().filter(([path]) => path === `${base}/${id}`);
const files = () => requests().filter(([path]) => path.endsWith('/file'));
const profiles = () => requests().filter(([path]) => path === `/api/v1/admin/providers/${providerId}`);
const certificates = () => requests().filter(([path]) => path.startsWith(`/api/v1/providers/${providerId}/credentials?`));
function Location() { const l = useLocation(); return <output data-testid="location">{l.pathname}{l.search}</output>; }
function mount(path = '/admin/providers?tab=verifications', strict = false) {
  const view = <MemoryRouter initialEntries={[path]}><App /><Location /></MemoryRouter>;
  return render(strict ? <StrictMode>{view}</StrictMode> : view);
}
async function detail(path = `/admin/credentials?providerId=${providerId}&submissionId=${id}`) { mount(path); await screen.findByRole('region', { name: 'Verification application' }); await screen.findByRole('region', { name: 'Other certificate records' }); }
async function open(decision: 'Approve' | 'Reject') { await userEvent.click(screen.getByRole('button', { name: decision })); return screen.getByRole('dialog'); }
beforeEach(() => {
  clearApiCache(); configureTokenStore({ getAccessToken: () => 'admin-token', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'admin', roles: ['admin'], displayName: 'Ada', email: 'ada@example.test' }, isLoading: false, isAuthenticated: true, signOut: vi.fn() } as unknown as ReturnType<typeof useAuth>);
  current = structuredClone(submission); queue = true; pages = 1; handler = normal; fetchMock.mockClear(); vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:protected-material') }); Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});
afterEach(async () => { cleanup(); clearApiCache(); vi.unstubAllGlobals(); await i18n.changeLanguage('en'); });

describe('entry points and application selection', () => {
  it('retains credential sidebar and removes all review queue navigation', async () => {
    mount('/admin/credentials'); await screen.findByText('Please select a provider from the provider list.');
    const nav = screen.getByRole('navigation', { name: 'Admin navigation' }); expect(within(nav).getByRole('link', { name: 'Provider Credentials' })).toBeInTheDocument(); expect(within(nav).getByRole('link', { name: 'Providers' })).toBeInTheDocument(); expect(screen.queryByRole('link', { name: 'Verification reviews' })).not.toBeInTheDocument(); expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each(['customer', 'provider'])('blocks %s from credentials before reads', async role => {
    vi.mocked(useAuth).mockReturnValue({ user: { id: 'other', roles: [role] }, isLoading: false, isAuthenticated: true } as ReturnType<typeof useAuth>);
    mount(`/admin/credentials?providerId=${providerId}`); expect(await screen.findByRole('heading', { name: /access|permission|restricted/i })).toBeInTheDocument(); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('redirects a legacy link with provider to credentials, never a queue', async () => {
    await detail(`/admin/provider-verifications/${id}?providerId=${providerId}`); expect(screen.getByTestId('location')).toHaveTextContent(`/admin/credentials?providerId=${providerId}&submissionId=${id}`); expect(lists()).toHaveLength(0);
  });
  it.each(['/admin/provider-verifications', `/admin/provider-verifications/${id}`])('returns a legacy link without provider to Providers: %s', async path => {
    handler = (path, options) => path.startsWith('/api/v1/providers?') ? json({ providers: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }) : normal(path, options);
    mount(path); await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/admin/providers')); expect(lists()).toHaveLength(0); expect(details()).toHaveLength(0); expect(screen.queryByRole('heading', { name: 'Verification reviews' })).not.toBeInTheDocument();
  });
  it('selects exactly one pending application and then reads detail once', async () => {
    await detail(`/admin/credentials?providerId=${providerId}`); expect(lists()).toHaveLength(1); expect(lists()[0][0]).toBe(`${base}?page=1&limit=1&status=pending&providerId=${providerId}`); expect(details()).toHaveLength(1); expect(profiles()).toHaveLength(1);
  });
  it('shows certificates with no pending application and does not query history', async () => {
    queue = false; mount(`/admin/credentials?providerId=${providerId}`); await screen.findByText('No pending verification application.'); expect(await screen.findByText('Electrical licence')).toBeInTheDocument(); expect(lists()).toHaveLength(1); expect(details()).toHaveLength(0); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
  it('blocks ambiguous pending selection', async () => {
    pages = 2; mount(`/admin/credentials?providerId=${providerId}`); await screen.findByText('Unable to load the verification application.'); expect(details()).toHaveLength(0); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
  it('returns to the same provider details when entered from details', async () => {
    await detail(`/admin/credentials?providerId=${providerId}&submissionId=${id}&from=provider-details&listPage=2`); expect(screen.getByRole('link', { name: 'Back to provider details' })).toHaveAttribute('href', `/admin/providers/${providerId}?page=2`);
  });
  it('blocks a provider mismatch', async () => {
    current.providerId = '55555555-5555-4555-8555-555555555555'; mount(`/admin/credentials?providerId=${providerId}&submissionId=${id}`); expect(await screen.findByRole('alert')).toHaveTextContent('does not belong'); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument(); expect(files()).toHaveLength(0);
  });
});

describe('information, files and loading errors', () => {
  it('renders current profile then application/actions, snapshot and linked materials, then other records', async () => {
    await detail(); expect(screen.getByRole('heading', { name: 'Current business name' })).toBeInTheDocument(); expect(screen.getByRole('heading', { name: 'Information submitted with this application' })).toBeInTheDocument();
    const app = screen.getByRole('region', { name: 'Verification application' }), linked = screen.getByRole('region', { name: 'Application materials' }), other = screen.getByRole('region', { name: 'Other certificate records' });
    expect(app.compareDocumentPosition(linked) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect(linked.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(app).getByText(/^pending$/i)).toBeInTheDocument(); expect(within(linked).getByText(/^pending$/i)).toBeInTheDocument(); expect(screen.getByText('Replaces certificate')).toBeInTheDocument(); expect(within(other).queryByText('Electrical licence')).not.toBeInTheDocument(); expect(await within(other).findByText('Other certificate')).toBeInTheDocument(); expect(within(other).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
  it('labels current_legacy truthfully', async () => { current.businessDetailsSource = 'current_legacy'; await detail(); expect(screen.getByText(/legacy application has no submission-time snapshot/)).toBeInTheDocument(); expect(screen.queryByRole('heading', { name: 'Information submitted with this application' })).not.toBeInTheDocument(); });
  it.each([403, 404, 500])('shows %s errors separately from no-application state', async status => {
    handler = (path, options) => path === `${base}/${id}` ? responseError(status, 'ERROR', 'SQL private stack') : normal(path, options); mount(`/admin/credentials?providerId=${providerId}&submissionId=${id}`);
    expect(await screen.findByText('Unable to load the verification application.')).toBeInTheDocument(); expect(screen.queryByText('No verification application submitted.')).not.toBeInTheDocument(); expect(screen.queryByText('SQL private stack')).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
  it('retains provider information on application failure and retries the application only', async () => {
    handler = (path, options) => path === `${base}/${id}` ? responseError(500, 'ERROR') : normal(path, options); mount(`/admin/credentials?providerId=${providerId}&submissionId=${id}`); await screen.findByText('Unable to load the verification application.'); await screen.findByRole('heading', { name: 'Current business name' });
    handler = normal; await userEvent.click(screen.getByRole('button', { name: 'Try again' })); await screen.findByRole('region', { name: 'Verification application' }); expect(profiles()).toHaveLength(1); expect(details()).toHaveLength(2);
  });
  it('fetches a material only on demand, protects duplicate clicks and releases URLs', async () => {
    await detail(); expect(files()).toHaveLength(0); const button = screen.getByRole('button', { name: /View material/ }); fireEvent.click(button); fireEvent.click(button);
    expect(await screen.findByRole('link', { name: 'Download licence.pdf' })).toHaveAttribute('href', 'blob:protected-material'); expect(files()).toHaveLength(1); expect(files()[0][1].headers).toMatchObject({ Authorization: 'Bearer admin-token' }); expect(files()[0][0]).not.toContain('token');
    await userEvent.click(screen.getByRole('button', { name: 'Close material' })); expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1); await userEvent.click(button); await screen.findByRole('link', { name: 'Download licence.pdf' }); cleanup(); expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
  it.each([403, 404, 500])('handles material %s without preloading or leaking internals', async status => { handler = (path, options) => path.endsWith('/file') ? responseError(status, 'ERROR', 'SQL private stack') : normal(path, options); await detail(); await userEvent.click(screen.getByRole('button', { name: /View material/ })); expect(await screen.findByRole('alert')).not.toHaveTextContent('SQL'); expect(files()).toHaveLength(1); });
});

describe('decisions and request limits', () => {
  it.each([
    ['approve', '', '', { decision: 'approve' }], ['approve', '', '   ', { decision: 'approve' }], ['approve', '', ' note ', { decision: 'approve', reviewNote: 'note' }],
    ['reject', ' x ', '', { decision: 'reject', rejectionReason: 'x' }], ['reject', ' ', '', null], ['reject', 'x'.repeat(2001), '', null], ['approve', '', 'x'.repeat(2001), null],
    ['reject', 'x'.repeat(2000), 'n'.repeat(2000), { decision: 'reject', rejectionReason: 'x'.repeat(2000), reviewNote: 'n'.repeat(2000) }],
  ] as const)('maps exact trim and length boundaries %#', (decision, reason, note, expected) => expect(verificationDecision(decision, reason, note)).toEqual(expected));
  it('uses exact English form copy, validates locally, traps focus and cancels without any requests', async () => {
    await detail(); const count = fetchMock.mock.calls.length; const trigger = screen.getByRole('button', { name: 'Reject' }); const dialog = await open('Reject');
    expect(within(dialog).getByRole('heading', { name: 'Reject verification?' })).toBeInTheDocument(); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm rejection' })); expect(screen.getByText('Enter a reason for rejection.')).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Confirm rejection' }); confirm.focus(); await userEvent.tab(); expect(within(dialog).getByRole('button', { name: 'Close dialog' })).toHaveFocus(); await userEvent.keyboard('{Escape}'); await waitFor(() => expect(trigger).toHaveFocus()); expect(fetchMock).toHaveBeenCalledTimes(count);
  });
  it.each(['Approve', 'Reject'] as const)('submits %s exactly once for the selected application and updates only from its response', async decision => {
    await detail(); const before = requests().length; const dialog = await open(decision);
    if (decision === 'Reject') fireEvent.change(screen.getByLabelText('Reason for rejection'), { target: { value: '  New material needed  ' } });
    await userEvent.click(within(dialog).getByRole('button', { name: decision === 'Approve' ? 'Confirm approval' : 'Confirm rejection' }));
    expect(await screen.findByText(decision === 'Approve' ? 'Verification approved.' : 'Verification rejected.')).toBeInTheDocument(); expect(requests('POST')).toHaveLength(1); expect(requests('POST')[0][0]).toBe(`${base}/${id}/decision`);
    expect(JSON.parse(requests('POST')[0][1].body as string)).toEqual(decision === 'Approve' ? { decision: 'approve' } : { decision: 'reject', rejectionReason: 'New material needed' });
    expect(requests()).toHaveLength(before); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument(); expect(screen.getByText('This application has already been reviewed.')).toBeInTheDocument(); expect(within(screen.getByRole('region', { name: 'Other certificate records' })).getByText(/^pending$/i)).toBeInTheDocument();
  });
  it('locks simultaneous confirmation, disables cancellation and Escape, and omits a blank review note', async () => {
    let resolve!: (value: Response) => void; handler = (path, options) => options.method === 'POST' ? new Promise<Response>(r => { resolve = r; }) : normal(path, options);
    await detail(); const dialog = await open('Approve'); const button = within(dialog).getByRole('button', { name: 'Confirm approval' }); fireEvent.click(button); fireEvent.click(button);
    expect(requests('POST')).toHaveLength(1); expect(JSON.parse(requests('POST')[0][1].body as string)).toEqual({ decision: 'approve' }); expect(screen.getByText('Submitting…')).toBeInTheDocument(); expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled(); await userEvent.keyboard('{Escape}'); expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => resolve(json({ submission: { ...current, status: 'verified' } }))); await screen.findByText('Verification approved.'); expect(screen.getByRole('heading', { name: 'Verification application' })).toHaveFocus();
  });
  it.each([null, 500])('checks latest detail once after uncertain %s and never automatically resends a decision', async status => {
    handler = (path, options) => options.method === 'POST' ? status === null ? Promise.reject(new Error('Offline')) : responseError(500, 'ERROR') : normal(path, options);
    await detail(); const dialog = await open('Reject'); fireEvent.change(screen.getByLabelText('Reason for rejection'), { target: { value: 'Keep this reason' } }); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm rejection' }));
    await waitFor(() => expect(details()).toHaveLength(2)); await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirm rejection' })).toBeEnabled()); expect(within(dialog).getByRole('status')).toHaveTextContent('This application is still pending.'); expect(screen.getByLabelText('Reason for rejection')).toHaveValue('Keep this reason'); expect(requests('POST')).toHaveLength(1); expect(screen.queryByText('Verification rejected.')).not.toBeInTheDocument();
  });
  it('keeps the decision blocked and inputs intact if the uncertainty check also fails, then permits a manual read', async () => {
    let reads = 0; handler = (path, options) => options.method === 'POST' ? responseError(500, 'ERROR') : path === `${base}/${id}` && ++reads > 1 ? responseError(500, 'ERROR') : normal(path, options);
    await detail(); const dialog = await open('Reject'); fireEvent.change(screen.getByLabelText('Reason for rejection'), { target: { value: 'Keep input' } }); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm rejection' })); await screen.findByText('Check the latest status before trying again. Your input has been kept.');
    expect(within(dialog).queryByRole('button', { name: 'Confirm rejection' })).not.toBeInTheDocument(); handler = normal; await userEvent.click(within(dialog).getByRole('button', { name: 'Check latest status' })); await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirm rejection' })).toBeEnabled()); expect(details()).toHaveLength(3); expect(requests('POST')).toHaveLength(1);
  });
  it.each(['VERIFICATION_ALREADY_REVIEWED', 'VERIFICATION_STATE_CHANGED'])('reloads exactly once on %s and removes stale review controls', async code => {
    handler = (path, options) => { if (options.method === 'POST') { current.status = 'verified'; return responseError(409, code); } return normal(path, options); };
    await detail(); const dialog = await open('Approve'); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' })); expect(await screen.findByText('This application has already been reviewed. The latest status has been loaded.')).toBeInTheDocument(); expect(details()).toHaveLength(2); expect(requests('POST')).toHaveLength(1); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('uses one necessary read when a successful response lacks full detail', async () => { handler = (path, options) => { if (options.method === 'POST') { current.status = 'verified'; return json({ submission: { id, status: 'verified' } }); } return normal(path, options); }; await detail(); const dialog = await open('Approve'); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' })); await screen.findByText('This application has already been reviewed. The latest status has been loaded.'); expect(details()).toHaveLength(2); expect(requests('POST')).toHaveLength(1); });
  it('respects shared 429 cooldown without retry loops', async () => { handler = (path, options) => options.method === 'POST' ? json({ error: { code: 'RATE_LIMITED', message: 'Wait' } }, 429, { 'Retry-After': '60' }) : normal(path, options); await detail(); const dialog = await open('Approve'); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' })); await screen.findByText(/Wait for the cooldown/); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' })); expect(requests('POST')).toHaveLength(1); expect(details()).toHaveLength(1); });
  it('switches the open approval dialog without repeating reads or changing its fields', async () => {
    await detail(); const dialog = await open('Approve'); const reads = fetchMock.mock.calls.length;
    await act(() => i18n.changeLanguage('tr'));
    expect(within(dialog).getByRole('heading', { name: 'Doğrulamayı onayla?' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Onayı doğrula' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(reads);
    await act(() => i18n.changeLanguage('en'));
    expect(within(dialog).getByRole('heading', { name: 'Approve verification?' })).toBeInTheDocument();
    expect(screen.queryByText('Approve this provider’s verification application?')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Review note (optional)')).not.toBeInTheDocument();
  });
  it('deduplicates strict remount reads', async () => { mount(`/admin/credentials?providerId=${providerId}&submissionId=${id}`, true); await screen.findByRole('region', { name: 'Verification application' }); await screen.findByRole('region', { name: 'Other certificate records' }); expect(details()).toHaveLength(1); expect(profiles()).toHaveLength(1); expect(certificates()).toHaveLength(1); });
  it('ignores stale submission responses after changing the selected application', async () => {
    const nextId = '44444444-4444-4444-8444-444444444444'; let resolve!: (value: Response) => void;
    handler = (path, options) => path === `${base}/${id}` ? new Promise<Response>(r => { resolve = r; }) : path === `${base}/${nextId}` ? json({ submission: { ...current, id: nextId, provider: { ...current.provider, businessName: 'New application provider' } } }) : normal(path, options);
    function Switch() { const go = useNavigate(); return <button onClick={() => go(`/admin/credentials?providerId=${providerId}&submissionId=${nextId}`)}>Switch record</button>; }
    render(<MemoryRouter initialEntries={[`/admin/credentials?providerId=${providerId}&submissionId=${id}`]}><Switch /><App /></MemoryRouter>); await userEvent.click(screen.getByRole('button', { name: 'Switch record' })); await screen.findAllByText('New application provider'); await act(async () => resolve(json({ submission: current }))); expect(screen.queryByText('Bright Sparks')).not.toBeInTheDocument(); expect(screen.getAllByText('New application provider')).toHaveLength(2);
  });
});
it('keeps a backend business rejection understandable after the mandatory 409 status read', async () => {
  handler = (path, options) => options.method === 'POST' ? responseError(409, 'PROVIDER_SUSPENDED', 'An unavailable provider cannot be approved.') : normal(path, options);
  await detail(); const dialog = await open('Approve'); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' }));
  expect(await screen.findByText('An unavailable provider cannot be approved.')).toBeInTheDocument(); expect(details()).toHaveLength(2); expect(requests('POST')).toHaveLength(1); expect(screen.queryByText('Verification approved.')).not.toBeInTheDocument();
});
it('reuses the existing authenticated refresh/replay mechanism without an independent refresh', async () => {
  let token = 'old-token', posts = 0; configureTokenStore({ getAccessToken: () => token, getRefreshToken: () => 'refresh-token', setSession: () => { token = 'new-token'; }, clear: vi.fn() });
  handler = (path, options) => { if (path === '/api/v1/auth/refresh') return json({ tokens: { accessToken: 'new-token', refreshToken: 'refresh-token' }, user: { id: 'admin' } }); if (options.method === 'POST' && ++posts === 1) return responseError(401, 'TOKEN_EXPIRED'); return normal(path, options); };
  await detail(); const dialog = await open('Approve'); await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' })); await screen.findByText('Verification approved.');
  expect(requests('POST').filter(([path]) => path.endsWith('/decision'))).toHaveLength(2); expect(requests('POST').filter(([path]) => path.endsWith('/auth/refresh'))).toHaveLength(1); expect(details()).toHaveLength(1);
});
it('keeps existing provider certificates accessible when the application fails, without treating them as application materials', async () => {
  handler = (path, options) => path === `${base}/${id}` ? responseError(500, 'ERROR') : normal(path, options);
  mount(`/admin/credentials?providerId=${providerId}&submissionId=${id}`);
  const region = await screen.findByRole('region', { name: 'Provider certificate records' }); expect(await within(region).findByText('Electrical licence')).toBeInTheDocument();
  expect(within(region).getByText('This list does not identify the materials linked to the unavailable application.')).toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument(); expect(certificates()).toHaveLength(1);
});

it('validates whitespace and length locally, preserves real reason and never sends notes', async () => {
  await detail(); const dialog = await open('Reject'), input = screen.getByLabelText('Reason for rejection'), button = within(dialog).getByRole('button', { name: 'Confirm rejection' });
  expect(input).toHaveAttribute('placeholder', 'Explain why this application is being rejected.'); expect(screen.queryByLabelText('Review note (optional)')).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: '   ' } }); await userEvent.click(button); expect(screen.getByText('Enter a reason for rejection.')).toBeInTheDocument(); expect(requests('POST')).toHaveLength(0);
  fireEvent.change(input, { target: { value: 'x'.repeat(2001) } }); await userEvent.click(button); expect(screen.getByText('The reason must be 2,000 characters or fewer.')).toBeInTheDocument(); expect(requests('POST')).toHaveLength(0);
  fireEvent.change(input, { target: { value: '  ' + 'x'.repeat(2000) + '  ' } }); await userEvent.click(button); await screen.findByText('Verification rejected.'); expect(JSON.parse(requests('POST')[0][1].body as string)).toEqual({ decision: 'reject', rejectionReason: 'x'.repeat(2000) });
});
it('keeps already reviewed explicit applications read-only', async () => {
  current.status = 'rejected'; current.rejectionReason = 'Earlier decision'; await detail(); expect(screen.getByText('Earlier decision')).toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument(); expect(lists()).toHaveLength(0);
});

it('clears previous application and reason when switching providers', async () => {
  const next = '66666666-6666-4666-8666-666666666666';
  handler = (path, options) => path === `/api/v1/admin/providers/${next}` ? json({ provider: { ...current.provider, id: next, businessName: 'Different provider' } }) : path.includes(`/providers/${next}/credentials?`) ? json({ credentials: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }) : path.startsWith(base + '?') && path.includes(next) ? json({ submissions: [], pagination: { page: 1, limit: 1, total: 0, totalPages: 0 } }) : normal(path, options);
  function Switch() { const go = useNavigate(); return <button onClick={() => go(`/admin/credentials?providerId=${next}`)}>Switch provider</button>; }
  render(<MemoryRouter initialEntries={[`/admin/credentials?providerId=${providerId}&submissionId=${id}`]}><Switch /><App /></MemoryRouter>);
  await screen.findByRole('region', { name: 'Verification application' }); await open('Reject'); fireEvent.change(screen.getByLabelText('Reason for rejection'), { target: { value: 'Previous provider reason' } }); await userEvent.click(screen.getByRole('button', { name: 'Cancel' })); await userEvent.click(screen.getByRole('button', { name: 'Switch provider' })); await screen.findByText('No pending verification application.'); expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument(); expect(screen.queryByText('Previous provider reason')).not.toBeInTheDocument(); expect(requests('POST')).toHaveLength(0);
});


it('removes redundant decision explanations and leaves the normal approval form empty', async () => {
  await detail();
  let dialog = await open('Approve');
  expect(within(dialog).queryByText('Approve this provider’s verification application?')).not.toBeInTheDocument();
  expect(dialog.querySelector('#verification-decision')).toBeEmptyDOMElement();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  dialog = await open('Reject');
  expect(within(dialog).queryByText('This will reject the selected verification application.')).not.toBeInTheDocument();
  expect(within(dialog).getByLabelText('Reason for rejection')).toBeInTheDocument();
});


it('keeps the rejection reason and request count when the language changes', async () => {
  await detail(); const dialog = await open('Reject');
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason for rejection' }), 'Please upload a clearer licence.');
  const reads = fetchMock.mock.calls.length;
  await act(() => i18n.changeLanguage('tr'));
  expect(within(dialog).getByRole('textbox', { name: 'Reddetme nedeni' })).toHaveValue('Please upload a clearer licence.');
  expect(within(dialog).getByRole('button', { name: 'Reddi doğrula' })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(reads);
  expect(requests('POST')).toHaveLength(0);
});

it('translates an existing application error without refetching', async () => {
  handler = (path, options) => path === base + '/' + id ? responseError(404, 'NOT_FOUND') : normal(path, options);
  mount('/admin/credentials?providerId=' + providerId + '&submissionId=' + id);
  await screen.findByText('Verification application not found.');
  await screen.findByRole('heading', { name: 'Current business name' });
  await screen.findByText('Other certificate');
  expect(details()).toHaveLength(1);
  expect(profiles()).toHaveLength(1);
  expect(certificates()).toHaveLength(1);
  expect(lists()).toHaveLength(0);
  expect(requests('POST')).toHaveLength(0);
  const reads = fetchMock.mock.calls.length;
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Doğrulama başvurusu bulunamadı.')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(reads);
});

it('translates a completed decision without submitting it again', async () => {
  await detail(); const dialog = await open('Approve');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' }));
  await screen.findByText('Verification approved.'); const count = fetchMock.mock.calls.length;
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Doğrulama onaylandı.')).toBeInTheDocument();
  expect(requests('POST')).toHaveLength(1); expect(fetchMock).toHaveBeenCalledTimes(count);
});
