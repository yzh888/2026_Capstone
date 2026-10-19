"""Real loopback HTTP verification with existing Backend JS client/validator."""

import json
import logging
import os
from pathlib import Path
import shutil
import socket
import subprocess
import threading
import time

import pytest
import uvicorn

from http_test_app import EXCEPTION_MARKER, REVIEW_MARKER, create_http_test_app


def test_original_backend_client_over_localhost_and_server_cleanup(caplog, capsys):
    node = shutil.which("node")
    if not node:
        pytest.skip("Node unavailable; this test never installs dependencies")
    repository = Path(__file__).resolve().parents[3]
    client = repository / "WorkShop-AI/backend/src/services/ai-review-client.service.js"
    validator = repository / "WorkShop-AI/backend/src/validators/review-analysis.validators.js"
    probe = subprocess.run([node, "-e", "require(process.argv[1])", str(validator)],
                           capture_output=True, text=True, timeout=10)
    if probe.returncode:
        if "Cannot find module 'zod'" in probe.stderr:
            pytest.skip("Set NODE_PATH to an already installed Zod; no installation is performed")
        pytest.fail("Backend validator could not load")

    # Keep the OS-assigned listener reserved through startup: no find-free-port race.
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    listener.listen(128)
    app, adapters = create_http_test_app()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, access_log=False,
                            log_config=None, lifespan="on", timeout_graceful_shutdown=2)
    server = uvicorn.Server(config)
    thread = threading.Thread(target=lambda: server.run(sockets=[listener]),
                              name="review-v1-local-http-test", daemon=True)
    completed = None
    with caplog.at_level(logging.INFO):
        try:
            thread.start()
            deadline = time.monotonic() + 5
            while not server.started and thread.is_alive() and time.monotonic() < deadline:
                time.sleep(0.01)
            assert server.started and thread.is_alive(), "Temporary localhost startup failed"
            env = dict(os.environ, REVIEW_HTTP_TEST_BASE=f"http://127.0.0.1:{port}",
                       REVIEW_HTTP_CLIENT_SOURCE=str(client), REVIEW_HTTP_VALIDATOR_SOURCE=str(validator))
            runner = Path(__file__).with_name("http_client_cases.cjs")
            completed = subprocess.run([node, str(runner)], env=env,
                                       capture_output=True, text=True, timeout=30)
        finally:
            server.should_exit = True
            if thread.ident:
                thread.join(timeout=4)
                if thread.is_alive():
                    server.force_exit = True
                    thread.join(timeout=3)
            listener.close()

    assert not thread.is_alive(), "Temporary server thread did not terminate"
    assert all(adapter.active == 0 for adapter in adapters.values())
    # Both a refused connection and successfully rebinding verify port release.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe_socket:
        probe_socket.settimeout(0.5)
        assert probe_socket.connect_ex(("127.0.0.1", port)) != 0
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as rebound:
        rebound.bind(("127.0.0.1", port))

    assert completed is not None
    summary = json.loads(completed.stdout)
    assert completed.returncode == 0, summary
    assert summary["passed"] == 15 and summary["failed"] == 0, summary
    captured = capsys.readouterr()
    for text in (caplog.text, captured.out, captured.err, completed.stderr):
        assert REVIEW_MARKER not in text and EXCEPTION_MARKER not in text
        assert "Traceback (most recent call last)" not in text
    assert "Application startup complete" in caplog.text
    assert "Application shutdown complete" in caplog.text
    # Safe counters/results only: no raw synthetic customer text in this output.
    print("LOCAL_HTTP_SUMMARY " + json.dumps({**summary, "serverStopped": True,
          "portReleased": True, "activeJobs": 0}))
