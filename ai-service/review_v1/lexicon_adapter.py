"""Personnel 1's pinned, unmodified lexicon behind a bounded worker boundary."""

import asyncio
from concurrent.futures import Future, ThreadPoolExecutor
import math
import threading

from .contracts import NLPResult, bounded_text
from .nlp import NLPUnavailable
from .personnel1_lexicon.backends import LexiconNLPBackend


def _consume_completion(future: asyncio.Future) -> None:
    # A timed-out/cancelled caller must not leave a late exception warning.
    # Never log the exception, traceback, input or result.
    if not future.cancelled():
        future.exception()


class Personnel1LexiconAdapter:
    """At most max_workers submitted computations, with no waiting work queue.

    Timeouts/cancellation detach the waiter, not the worker. Capacity is released
    only by the concurrent Future's completion callback. This is appropriate for
    the measured, bounded 5000-UTF-16-unit lexicon workload, not arbitrary models
    or untrusted code. Threads cannot forcibly stop a stuck computation.
    """

    def __init__(self, *, max_workers: int = 2) -> None:
        if type(max_workers) is not int or not 1 <= max_workers <= 32:
            raise ValueError("Worker limit must be an integer between 1 and 32")
        self._limit = max_workers
        self._lock = threading.Lock()
        self._unfinished: set[Future] = set()
        self._closed = False
        self._executor = ThreadPoolExecutor(
            max_workers=max_workers, thread_name_prefix="review-lexicon"
        )

    @property
    def unfinished_count(self) -> int:
        """Resource count only; contains no review or customer information."""
        with self._lock:
            return len(self._unfinished)

    @staticmethod
    def _compute(review_text: str) -> NLPResult:
        # The source API is async, but its CPU work executes in this worker's
        # private event loop, never the FastAPI loop. No default executor used.
        result = asyncio.run(LexiconNLPBackend().analyze(review_text))
        # Explicitly translate the foreign type; do not trust its looser schema.
        return NLPResult(
            sentiment=result.sentiment,
            sentimentScore=result.sentiment_score,
            complaints=list(result.complaints),
            strengths=list(result.strengths),
            modelVersion=result.model_version,
        )

    def _finished(self, future: Future) -> None:
        with self._lock:
            self._unfinished.discard(future)

    def _submit(self, review_text: str) -> Future:
        with self._lock:
            if self._closed or len(self._unfinished) >= self._limit:
                raise NLPUnavailable()  # Fail fast instead of queueing reviews.
            future = self._executor.submit(self._compute, review_text)
            self._unfinished.add(future)
        # A fast job can already be finished; callbacks must run outside lock.
        future.add_done_callback(self._finished)
        return future

    async def analyze(self, review_text: str, *, timeout_seconds: float) -> NLPResult:
        if not isinstance(review_text, str):
            raise TypeError("Review text must be a string")
        bounded_text(review_text, 5000, trim=False)
        if (isinstance(timeout_seconds, bool)
                or not isinstance(timeout_seconds, (int, float))
                or not math.isfinite(timeout_seconds) or timeout_seconds <= 0):
            raise ValueError("Timeout must be positive and finite")
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout_seconds
        future = asyncio.wrap_future(self._submit(review_text))
        future.add_done_callback(_consume_completion)
        # asyncio.wait does not cancel the actual computation when its waiter
        # is cancelled or its timeout expires. Do not use a cancellation-driven
        # semaphore/finally release here: the thread may still be computing.
        done, _ = await asyncio.wait({future}, timeout=max(0, deadline - loop.time()))
        if not done or loop.time() >= deadline:
            raise TimeoutError() from None
        return future.result()

    async def aclose(self, *, timeout_seconds: float = 2.0) -> bool:
        """Stop admissions; bounded wait for actual workers. False means busy.

        Even after the wait expires, existing jobs retain their slots until
        completion. Call again to await them; this does not kill worker threads.
        """
        if (isinstance(timeout_seconds, bool)
                or not isinstance(timeout_seconds, (int, float))
                or not math.isfinite(timeout_seconds) or timeout_seconds < 0):
            raise ValueError("Shutdown timeout must be finite and nonnegative")
        with self._lock:
            self._closed = True
            unfinished = tuple(self._unfinished)
        self._executor.shutdown(wait=False, cancel_futures=False)
        if unfinished:
            futures = {asyncio.wrap_future(future) for future in unfinished}
            for future in futures:
                future.add_done_callback(_consume_completion)
            _, pending = await asyncio.wait(futures, timeout=timeout_seconds)
            return not pending
        return True
