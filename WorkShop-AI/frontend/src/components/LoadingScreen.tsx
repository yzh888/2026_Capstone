export function LoadingScreen({ message = 'Loading your account…' }: { message?: string }) {
  return <main className="center-card" aria-live="polite" aria-busy="true"><div className="spinner" aria-hidden="true" /><p>{message}</p></main>;
}
