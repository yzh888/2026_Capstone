export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  sentAt: string;
  readAt: string | null;
}

export interface ChatConversation {
  id: string;
  customerId: string;
  providerId: string;
  serviceRequestId: string | null;
  bookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface MessagePage {
  messages: ChatMessage[];
  pagination: Pagination;
}

export interface ConversationPage {
  conversations: ChatConversation[];
  pagination: Pagination;
}

export interface HttpError extends Error {
  status?: number;
  code?: string;
  retryAfterMs?: number;
}

export interface HttpAdapter {
  get(path: string, init: { signal: AbortSignal }): Promise<unknown>;
}

export interface ClientSocket {
  active?: boolean;
  on(event: string, listener: (...args: any[]) => void): unknown;
  emit(event: string, ...args: any[]): unknown;
  connect(): unknown;
  disconnect(): unknown;
  removeAllListeners?(): unknown;
}

export interface SocketFactoryOptions {
  autoConnect: false;
  forceNew: true;
  reconnection: true;
  auth: (callback: (data: { token: string | null }) => void) => void;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'auth_failed';

export interface ConnectionState {
  status: ConnectionStatus;
  reason: string;
}

export type MessageSyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'incomplete'
  | 'inconsistent'
  | 'unavailable'
  | 'error'
  | 'paused';

export type ConversationSyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'incomplete'
  | 'inconsistent'
  | 'error'
  | 'paused';

export interface SyncError {
  code: string;
  status: number | null;
  message: string;
}

export interface MessageSyncState {
  status: MessageSyncStatus;
  total: number | null;
  reason: string | null;
  error: SyncError | null;
  resumeAt: number | null;
  subscribed: boolean;
}

export interface ConversationSyncState {
  status: ConversationSyncStatus;
  total: number | null;
  reason: string | null;
  error: SyncError | null;
  resumeAt: number | null;
}

export interface MessagesEvent {
  conversationId: string | null;
  messages: ReadonlyArray<Readonly<ChatMessage>>;
  sync: MessageSyncState;
}

export interface ConversationsEvent {
  conversations: ReadonlyArray<Readonly<ChatConversation>>;
  sync: ConversationSyncState;
}

export interface ActivityEvent {
  kind: 'message' | 'created';
  conversationId: string;
  serviceRequestId: string | null;
  message: ChatMessage | null;
}

export interface ErrorEvent {
  code: string;
  message: string;
  [detail: string]: unknown;
}

export interface ChatClientOptions {
  pageLimit: number;
  maxPagesPerPass: number;
  batchDelayMs: number;
  checkIntervalMs: number;
  discoveryIntervalMs: number;
  ackTimeoutMs: number;
  retryDelaysMs: number[];
  maxReadsPerWindow: number;
  windowMs: number;
  retryAfterDefaultMs: number;
  maxRateLimitRetries: number;
  tokenExpirySkewMs: number;
}

export interface ChatClientConfig {
  socketUrl: string;
  createSocket: (url: string, options: SocketFactoryOptions) => ClientSocket;
  getAccessToken: () => string | null;
  refreshSession: () => Promise<unknown>;
  http: HttpAdapter;
  onConnectionState?: (event: ConnectionState) => void;
  onConversations?: (event: ConversationsEvent) => void;
  onMessages?: (event: MessagesEvent) => void;
  onActivity?: (event: ActivityEvent) => void;
  onError?: (event: ErrorEvent) => void;
  options?: Partial<ChatClientOptions>;
}

export interface ReadSchedulerState {
  queued: number;
  readsInWindow: number;
  running: boolean;
  paused: boolean;
  resumeAt: number | null;
  rateLimitedUntil: number | null;
}

export interface ChatClientState {
  session: { generation: number | string; userId: unknown } | null;
  connection: ConnectionState;
  selectedConversationId: string | null;
  messages: MessageSyncState & { count: number };
  conversations: ConversationSyncState & { count: number };
  reads: ReadSchedulerState;
}

export interface ChatClient {
  start(session?: { userId?: unknown; generation?: number | string }): void;
  stop(): void;
  selectConversation(conversationId: string | null): void;
  messageSent(conversationId: string, message: ChatMessage): void;
  setActive(active: boolean): void;
  refresh(): void;
  getState(): ChatClientState;
}

export function createChatClient(config: ChatClientConfig): ChatClient;

export const DEFAULT_OPTIONS: ChatClientOptions;

export interface MessageStore {
  reset(conversationId: string | null): void;
  add(message: unknown): 'added' | 'duplicate' | 'rejected';
  addAll(messages: unknown[]): { added: number; rejected: number };
  count(): number;
  has(id: string): boolean;
  getConversationId(): string | null;
  getLastRejection(): string | null;
  snapshot(): ReadonlyArray<Readonly<ChatMessage>>;
}

export interface ConversationIndex {
  reset(): void;
  upsert(conversation: unknown): 'added' | 'updated' | 'unchanged' | 'rejected';
  upsertAll(conversations: unknown[]): { added: number; updated: number; rejected: number };
  touch(conversationId: string, at: string): boolean;
  count(): number;
  has(id: string): boolean;
  get(id: string): Readonly<ChatConversation> | null;
  getLastRejection(): string | null;
  snapshot(): ReadonlyArray<Readonly<ChatConversation>>;
}

export interface ReadScheduler {
  run<T>(task: (signal: AbortSignal | null) => Promise<T>, options?: { signal?: AbortSignal | null }): Promise<T>;
  getState(): ReadSchedulerState;
}

export interface ScanResult {
  status: 'synced' | 'incomplete' | 'inconsistent';
  total: number | null;
  reads: number;
  nextPage: number | null;
  reason?: string;
}

export interface ScanCursor {
  nextPage?: number | null;
  total?: number | null;
}

export function createMessageStore(): MessageStore;
export function createConversationIndex(): ConversationIndex;
export function createReadScheduler(options?: {
  maxReadsPerWindow?: number;
  windowMs?: number;
  retryAfterDefaultMs?: number;
  maxRateLimitRetries?: number;
  onStateChange?: (state: ReadSchedulerState) => void;
}): ReadScheduler;

export function runRecoveryPass(input: {
  conversationId: string;
  store: MessageStore;
  read: (path: string, signal: AbortSignal | null) => Promise<unknown>;
  pageLimit: number;
  maxPagesPerPass: number;
  cursor: ScanCursor;
  signal?: AbortSignal | null;
}): Promise<ScanResult>;

export function runDiscoveryPass(input: {
  index: ConversationIndex;
  read: (path: string, signal: AbortSignal | null) => Promise<unknown>;
  pageLimit: number;
  maxPagesPerPass: number;
  cursor: ScanCursor;
  signal?: AbortSignal | null;
}): Promise<ScanResult>;

export function runCountVerifiedScan(input: {
  collection: { count(): number; ingest(items: unknown[]): { added: number; rejected: number } };
  fetch: {
    first(page: number, limit: number, signal: AbortSignal | null): Promise<{ items: unknown[]; total: number }>;
    page(page: number, limit: number, signal: AbortSignal | null): Promise<{ items: unknown[]; total: number }>;
    verify(page: number, limit: number, signal: AbortSignal | null): Promise<{ items: unknown[]; total: number }>;
  };
  pageLimit: number;
  maxPagesPerPass: number;
  cursor?: ScanCursor;
  signal?: AbortSignal | null;
  firstCoversPageOne?: boolean;
  refreshAll?: boolean;
}): Promise<ScanResult>;

export function decodeTokenExpiry(token: unknown): number | null;
export function isTokenExpired(token: unknown, skewMs?: number, now?: number): boolean;
