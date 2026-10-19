"""Portable acceptance: no assessment fixtures, saved outputs, Git or database."""

import json
from pathlib import Path
import shutil
import socket
import subprocess
import threading
import time

from fastapi.testclient import TestClient
import pytest
import uvicorn

from review_v1.week10_app import create_week10_app


CASES = [
    ("The repair was excellent.", "positive", [], ["service quality"]),
    ("The repair was terrible.", "negative", ["service quality"], []),
    ("The appointment took place on Tuesday afternoon.", "neutral", [], []),
    ("The repair was excellent but late.", "mixed", ["punctuality"], ["service quality"]),
    ("The provider did not fix the leak.", "negative", ["service quality"], []),
]
FIELDS = {"contractVersion", "reviewId", "sentiment", "sentimentScore", "complaints", "strengths",
          "fakeRiskScore", "suspicious", "suspiciousReasons", "modelVersion"}


def payload(text):
    return dict(contractVersion="1.0", reviewId="5B0A2F3E-8C1D-4E5F-9A6B-7C8D9E0F1A2B", reviewText=text,
                ratings=dict(overall=5, serviceQuality=5, communication=5, priceSatisfaction=5, punctuality=5),
                signals=dict(minutesAfterBookingCompletion=None, reviewerPreviousReviewCount=0,
                             providerReviewsLast24Hours=1000))


@pytest.mark.parametrize("text,sentiment,complaints,strengths", CASES)
def test_actual_week10_contract_without_saved_outputs(text, sentiment, complaints, strengths):
    with TestClient(create_week10_app(mode="lexicon")) as client:
        response = client.post("/ai/reviews/analyze", json=payload(text))
    assert response.status_code == 200
    result = response.json()
    assert set(result) == FIELDS and result["reviewId"] == payload(text)["reviewId"]
    assert (result["sentiment"], result["complaints"], result["strengths"]) == (sentiment, complaints, strengths)
    assert type(result["sentimentScore"]) is float and 0 <= result["sentimentScore"] <= 1
    assert (result["fakeRiskScore"], result["suspicious"], result["suspiciousReasons"]) == (0, False, [])
    assert result["modelVersion"] == "review-risk-v1.1/review-nlp-lexicon-v1"


def test_portable_loopback_original_backend_client_validator_and_cleanup():
    node = shutil.which("node")
    if not node:
        pytest.skip("BLOCKED: existing Node runtime required; no installation")
    root = Path(__file__).resolve().parents[3]
    validator = root / "WorkShop-AI/backend/src/validators/review-analysis.validators.js"
    backend_client = root / "WorkShop-AI/backend/src/services/ai-review-client.service.js"
    probe = subprocess.run([node, "-e", "require(process.argv[1])", str(validator)],
                           capture_output=True, text=True, timeout=10)
    if probe.returncode:
        if "Cannot find module 'zod'" in probe.stderr:
            pytest.skip("BLOCKED: existing Zod required; no installation")
        pytest.fail("Backend validator failed to load (details withheld)")
    listener = socket.socket()
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    listener.listen(128)
    config = uvicorn.Config(create_week10_app(mode="lexicon"), host="127.0.0.1", port=port,
                            access_log=False, log_config=None, lifespan="on", timeout_graceful_shutdown=2)
    server = uvicorn.Server(config)
    thread = threading.Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
    script = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {requestReviewAnalysis} = require(process.argv[1]);
const {parseAnalysisResponse} = require(process.argv[2]);
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
assert.equal(new URL(input.url).hostname, '127.0.0.1');
(async () => {
  for (const item of input.cases) {
    const result = await requestReviewAnalysis(item.request, {serviceUrl:input.url, timeoutMs:10000});
    assert.deepEqual(parseAnalysisResponse(result,item.request.reviewId),result);
    assert.deepEqual(Object.keys(result).sort(), input.fields.sort());
    assert.equal(result.sentiment,item.sentiment);
    assert.deepEqual(result.complaints,item.complaints);
    assert.deepEqual(result.strengths,item.strengths);
    assert.equal(result.fakeRiskScore,0);
    assert.equal(result.suspicious,false);
    assert.equal(result.modelVersion,'review-risk-v1.1/review-nlp-lexicon-v1');
  }
  process.stdout.write('PORTABLE_HTTP_PASS_5');
})().catch(() => {process.stdout.write('PORTABLE_HTTP_FAILED');process.exitCode=1;});
"""
    try:
        thread.start()
        deadline = time.monotonic() + 5
        while not server.started and thread.is_alive() and time.monotonic() < deadline:
            time.sleep(0.01)
        assert server.started
        data = dict(url=f"http://127.0.0.1:{port}/ai/reviews/analyze", fields=sorted(FIELDS), cases=[
            dict(request=payload(text), sentiment=sentiment, complaints=complaints, strengths=strengths)
            for text, sentiment, complaints, strengths in CASES])
        result = subprocess.run([node, "-e", script, str(backend_client), str(validator)],
                                input=json.dumps(data), text=True, capture_output=True, timeout=15)
        assert result.returncode == 0 and result.stdout == "PORTABLE_HTTP_PASS_5"
    finally:
        server.should_exit = True
        if thread.ident:
            thread.join(timeout=4)
        listener.close()
    assert not thread.is_alive()
    with socket.socket() as sock:
        sock.settimeout(0.5)
        assert sock.connect_ex(("127.0.0.1", port)) != 0
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", port))
