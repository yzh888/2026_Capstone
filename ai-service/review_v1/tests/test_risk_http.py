"""Actual experimental risk + actual Week10 NLP + original Backend HTTP/validator."""

import json
from pathlib import Path
import shutil
import socket
import subprocess
import threading
import time

import pytest
import uvicorn

from review_v1.week10_app import create_week10_app
from test_experimental_risk import ADMISSION, TEMPLATE, VERSION, request


def test_experimental_risk_original_backend_over_real_loopback(caplog):
    node = shutil.which("node")
    if not node:
        pytest.skip("BLOCKED: Node unavailable; no installation")
    root = Path(__file__).resolve().parents[3]
    validator = root / "WorkShop-AI/backend/src/validators/review-analysis.validators.js"
    backend_client = root / "WorkShop-AI/backend/src/services/ai-review-client.service.js"
    probe = subprocess.run([node, "-e", "require(process.argv[1])", str(validator)],
                           capture_output=True, text=True, timeout=10)
    if probe.returncode:
        if "Cannot find module 'zod'" in probe.stderr:
            pytest.skip("BLOCKED: installed Zod unavailable; no installation")
        pytest.fail("Backend validator could not load (details withheld)")
    listener = socket.socket()
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    listener.listen(128)
    server = uvicorn.Server(uvicorn.Config(create_week10_app(mode="lexicon", risk_mode="experimental_v1"),
        host="127.0.0.1", port=port, access_log=False, log_config=None, lifespan="on", timeout_graceful_shutdown=2))
    thread = threading.Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
    script = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {requestReviewAnalysis} = require(process.argv[1]);
const {parseAnalysisResponse} = require(process.argv[2]);
const data = JSON.parse(fs.readFileSync(0,'utf8'));
assert.equal(new URL(data.url).hostname,'127.0.0.1');
(async () => {
  for (const item of data.cases) {
    const result = await requestReviewAnalysis(item.request,{serviceUrl:data.url,timeoutMs:10000});
    assert.deepEqual(parseAnalysisResponse(result,item.request.reviewId),result);
    assert.equal(Object.keys(result).length,10);
    assert.equal(result.reviewId,item.request.reviewId);
    assert.equal(result.fakeRiskScore,item.score);
    assert.equal(result.suspicious,item.score>=0.8);
    assert.equal(result.modelVersion,data.version);
    assert.equal(result.suspiciousReasons.length,(item.score>=0.8 ? 1 : 0)+([0.2,1].includes(item.score) ? 1 : 0));
  }
  await assert.rejects(requestReviewAnalysis({...data.cases[0].request,reviewText:''},
      {serviceUrl:data.url,timeoutMs:10000}), e=>e.code==='REQUEST_REJECTED' && e.retryable===false);
  const abort = new AbortController(); abort.abort();
  await assert.rejects(requestReviewAnalysis(data.cases[0].request,
      {serviceUrl:data.url,timeoutMs:10000,signal:abort.signal}), e=>e.code==='CANCELLED');
  process.stdout.write('RISK_HTTP_PASS_7');
})().catch(() => {process.stdout.write('RISK_HTTP_FAILED');process.exitCode=1;});
"""
    try:
        thread.start()
        deadline = time.monotonic() + 5
        while not server.started and thread.is_alive() and time.monotonic() < deadline:
            time.sleep(0.01)
        assert server.started
        data = dict(url=f"http://127.0.0.1:{port}/ai/reviews/analyze", version=VERSION, cases=[
            dict(request=request(text), score=score) for text, score in
            (("Excellent repair.", 0), ("Terrible repair.", 0), (TEMPLATE, 0.2), (ADMISSION, 0.8),
             (ADMISSION + " " + TEMPLATE, 1))])
        result = subprocess.run([node, "-e", script, str(backend_client), str(validator)],
                                input=json.dumps(data), text=True, capture_output=True, timeout=15)
        assert result.returncode == 0 and result.stdout == "RISK_HTTP_PASS_7"
        assert ADMISSION not in result.stderr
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
    assert ADMISSION not in caplog.text
