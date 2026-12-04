"""Read-only client of the Google Analytics 4 Data API (v1beta, REST)."""

from __future__ import annotations

import threading
from pathlib import Path

import requests
from google.auth.transport.requests import Request
from google.oauth2 import service_account

SCOPE = "https://www.googleapis.com/auth/analytics.readonly"
API = "https://analyticsdata.googleapis.com/v1beta"
TIMEOUT = 30


class GAError(RuntimeError):
    """The Data API answered with an error."""


class GA:
    """One GA4 property, queried with a service account key."""

    def __init__(self, property_id: str, key_file: Path):
        self._url = f"{API}/properties/{property_id}"
        self._creds = service_account.Credentials.from_service_account_file(str(key_file), scopes=[SCOPE])
        self._lock = threading.Lock()

    def report(self, body: dict) -> list[dict]:
        """Run a standard report; one flat dict per row."""
        return self._run("runReport", body)

    def realtime(self, body: dict) -> list[dict]:
        """Run a realtime report (last 30 minutes); one flat dict per row."""
        return self._run("runRealtimeReport", body)

    def _token(self) -> str:
        with self._lock:
            if not self._creds.valid:
                self._creds.refresh(Request())
            return self._creds.token

    def _run(self, method: str, body: dict) -> list[dict]:
        body = {"limit": 10000, **body}
        resp = requests.post(
            f"{self._url}:{method}",
            headers={"Authorization": f"Bearer {self._token()}"},
            json=body,
            timeout=TIMEOUT,
        )
        data = resp.json()
        if "error" in data:
            err = data["error"]
            raise GAError(f"{err.get('status', resp.status_code)}: {err.get('message', '')}")
        dims = [h["name"] for h in data.get("dimensionHeaders", [])]
        mets = [h["name"] for h in data.get("metricHeaders", [])]
        rows = []
        for row in data.get("rows", []):
            flat = {name: v["value"] for name, v in zip(dims, row.get("dimensionValues", []))}
            flat.update({name: _number(v["value"]) for name, v in zip(mets, row.get("metricValues", []))})
            rows.append(flat)
        return rows


def _number(text: str) -> int | float:
    value = float(text)
    return int(value) if value.is_integer() else value
