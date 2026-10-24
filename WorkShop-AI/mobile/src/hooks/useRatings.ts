import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ApiError } from '../api/client';
import { ratingsApi } from '../api/ratings';
import { emptyRatings, validRatings, type BookingReview } from '../types/ratings';
import type { UserMessage } from '../utils/errors';

// Errors are kept as a translation key or the original API error, so the text is
// chosen when it is shown and follows a language change.
function errorMessage(error: unknown, fallbackKey: string): UserMessage {
  return error instanceof ApiError ? { error } : { key: fallbackKey };
}
export function useBookingReview(bookingId: string) {
  const [review, setReview] = useState<BookingReview | null>(null);
  const [ratings, setRatings] = useState({ ...emptyRatings });
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);
  const [ready, setReady] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [revision, setRevision] = useState(0);
  const lock = useRef(false), alive = useRef(true), blocked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useFocusEffect(useCallback(() => { setRevision(n => n + 1); }, []));
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setReady(false);
    ratingsApi.booking(bookingId, controller.signal).then(result => {
      if (!controller.signal.aborted) setReview(result.review);
    }).catch(e => {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.code === 'REVIEW_NOT_FOUND') { setReview(null); setReady(!blocked.current); }
      else setError(errorMessage(e, 'ratings.errors.checkFailed'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [bookingId, revision]);
  async function submit() {
    if (lock.current || !ready || review) return;
    if (!validRatings(ratings)) { setError({ key: 'ratings.errors.incomplete' }); return; }
    if (text.trim().length > 5000) { setError({ key: 'ratings.errors.tooLong' }); return; }
    lock.current = true; setBusy(true); setError(null);
    try {
      const result = await ratingsApi.create(bookingId, { ...ratings, reviewText: text.trim() || null });
      if (alive.current) { setReview(result.review); setReady(false); setSubmitted(true); }
    } catch (e) {
      if (!alive.current) return;
      // Recheck after any uncertain result, including a lost success response.
      setReady(false);
      if (e instanceof ApiError && ['BOOKING_NOT_COMPLETED', 'FORBIDDEN'].includes(e.code)) blocked.current = true;
      setRevision(n => n + 1);
      setError(errorMessage(e, 'ratings.errors.submitFailed'));
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  return { review, ratings, setRatings, text, setText, loading, busy, error, ready, submitted, submit, retry: () => { setError(null); setRevision(n => n + 1); } };
}
export function useRatingResource<T>(load: (id: string, signal: AbortSignal) => Promise<T>, id: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<UserMessage | null>(null);
  const [revision, setRevision] = useState(0);
  useFocusEffect(useCallback(() => { setRevision(n => n + 1); }, []));
  useEffect(() => {
    const controller = new AbortController(); setData(undefined); setError(null);
    load(id, controller.signal).then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(e => { if (!controller.signal.aborted) setError(errorMessage(e, 'ratings.errors.loadFailed')); });
    return () => controller.abort();
  }, [load, id, revision]);
  return { data, error, retry: () => { setError(null); setRevision(n => n + 1); } };
}
