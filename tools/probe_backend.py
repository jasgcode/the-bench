"""Classify the process on the local API port.

free: nothing is listening
bench: GET /health is JSON {"status": "ok"} and GET /api/auth/config exists
foreign: something else answered (Python SimpleHTTP, an old server, a hang)
"""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
from typing import Literal

Kind = Literal["free", "bench", "foreign"]
FrontendKind = Literal["free", "occupied"]


class _FreeError(Exception):
    pass


class _ForeignError(Exception):
    pass


def classify_backend(base_url: str, timeout: float = 1.0) -> Kind:
    base = base_url.rstrip("/")
    try:
        health = _get_json(f"{base}/health", timeout=timeout)
    except _FreeError:
        return "free"
    except _ForeignError:
        return "foreign"
    if health.get("status") != "ok":
        return "foreign"
    try:
        config = _get_json(f"{base}/api/auth/config", timeout=timeout)
    except (_FreeError, _ForeignError):
        return "foreign"
    if "clientId" not in config and "client_id" not in config:
        return "foreign"
    return "bench"


def classify_frontend(base_url: str, timeout: float = 1.0) -> FrontendKind:
    try:
        urllib.request.urlopen(base_url, timeout=timeout).read()
    except urllib.error.HTTPError:
        return "occupied"
    except urllib.error.URLError as exc:
        if _is_free(exc.reason):
            return "free"
        return "occupied"
    except TimeoutError:
        return "occupied"
    return "occupied"


def _get_json(url: str, timeout: float) -> dict:
    request = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
            content_type = response.headers.get_content_type()
    except urllib.error.HTTPError as exc:
        raise _ForeignError from exc
    except urllib.error.URLError as exc:
        if _is_free(exc.reason):
            raise _FreeError from exc
        raise _ForeignError from exc
    except TimeoutError as exc:
        raise _ForeignError from exc
    if content_type != "application/json":
        raise _ForeignError
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise _ForeignError from exc
    if not isinstance(payload, dict):
        raise _ForeignError
    return payload


def _is_free(reason: object) -> bool:
    if isinstance(reason, ConnectionRefusedError):
        return True
    errno = getattr(reason, "errno", None)
    if errno in {61, 111}:
        return True
    return "connection refused" in str(reason).lower()


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
    kind = sys.argv[2] if len(sys.argv) > 2 else "backend"
    if kind == "frontend":
        print(classify_frontend(target))
    else:
        print(classify_backend(target))
