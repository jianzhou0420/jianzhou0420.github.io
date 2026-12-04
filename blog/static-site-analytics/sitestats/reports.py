"""The two payloads the page shows: the realtime block and the stats of a date range.

Each payload is a handful of independent GA reports, fetched in parallel and
shaped into plain lists the page can draw without further arithmetic.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import config
from ga import GA

RANGES = {"7d": 7, "30d": 30, "90d": 90, "all": None}
TOP = {"countries": 20, "cities": 20, "pages": 30, "sources": 15, "outbound": 60}


def _names(*names: str) -> list[dict]:
    return [{"name": n} for n in names]


def _by(metric: str) -> list[dict]:
    return [{"metric": {"metricName": metric}, "desc": True}]


def _event(name: str) -> dict:
    return {"filter": {"fieldName": "eventName", "stringFilter": {"value": name}}}


def _all_of(*filters: dict) -> dict:
    return {"andGroup": {"expressions": list(filters)}}


# Only hits on the public site count: a local preview of a page reports to the
# same property unless the loader stops it, and would show up as visitors.
ON_SITE = {"filter": {"fieldName": "hostName", "stringFilter": {"value": config.SITE_HOST}}}


def _fetch_all(jobs: dict) -> dict:
    """Run every zero-argument job in its own thread; same keys, their results."""
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        futures = {key: pool.submit(job) for key, job in jobs.items()}
        return {key: future.result() for key, future in futures.items()}


class Reports:
    def __init__(self, ga: GA):
        self._ga = ga
        self._tz = ZoneInfo(config.TIMEZONE)

    # ---- realtime ---------------------------------------------------------

    def realtime(self) -> dict:
        ga = self._ga
        got = _fetch_all({
            "total": lambda: ga.realtime({"metrics": _names("activeUsers")}),
            "minutes": lambda: ga.realtime({"dimensions": _names("minutesAgo"), "metrics": _names("activeUsers")}),
            "countries": lambda: ga.realtime({"dimensions": _names("country"), "metrics": _names("activeUsers"),
                                             "orderBys": _by("activeUsers")}),
            "pages": lambda: ga.realtime({"dimensions": _names("unifiedScreenName"),
                                         "metrics": _names("screenPageViews"), "orderBys": _by("screenPageViews")}),
            "events": lambda: ga.realtime({"dimensions": _names("eventName"), "metrics": _names("eventCount")}),
        })
        per_minute = [0] * 30
        for row in got["minutes"]:
            minute = int(row["minutesAgo"])
            if 0 <= minute < 30:
                per_minute[minute] = row["activeUsers"]
        events = {row["eventName"]: row["eventCount"] for row in got["events"]}
        return {
            "fetched_at": self._now().isoformat(timespec="seconds"),
            "active_users": got["total"][0]["activeUsers"] if got["total"] else 0,
            # index 0 = the current minute, index 29 = 29 minutes ago
            "per_minute": per_minute,
            "countries": [{"label": r["country"], "value": r["activeUsers"]} for r in got["countries"]],
            "pages": [{"label": r["unifiedScreenName"], "value": r["screenPageViews"]} for r in got["pages"]],
            "page_views": events.get("page_view", 0),
            "outbound_clicks": events.get("outbound_click", 0),
        }

    # ---- stats of a date range ---------------------------------------------

    def stats(self, range_key: str) -> dict:
        if range_key not in RANGES:
            raise ValueError(f"unknown range {range_key!r}")
        today = self._now().date()
        days = RANGES[range_key]
        start = date.fromisoformat(config.FIRST_DATE) if days is None else today - timedelta(days=days - 1)
        span = [{"startDate": start.isoformat(), "endDate": today.isoformat()}]
        ga = self._ga

        def ranked(dimensions: tuple, metrics: tuple, order: str, **extra) -> list[dict]:
            return ga.report({"dateRanges": span, "dimensions": _names(*dimensions), "metrics": _names(*metrics),
                              "orderBys": _by(order), "dimensionFilter": ON_SITE, **extra})

        got = _fetch_all({
            "headline": lambda: self._headline(today),
            "totals": lambda: ga.report({"dateRanges": span, "dimensionFilter": ON_SITE,
                                         "metrics": _names("activeUsers", "newUsers", "sessions", "screenPageViews")}),
            "series": lambda: self._series(start, today, monthly=days is None),
            "countries": lambda: ranked(("country", "countryId"), ("activeUsers",), "activeUsers"),
            "cities": lambda: ranked(("city", "country"), ("activeUsers",), "activeUsers"),
            "pages": lambda: ranked(("pagePath",), ("screenPageViews", "activeUsers"), "screenPageViews"),
            "sources": lambda: ranked(("sessionSource", "sessionMedium"), ("sessions",), "sessions"),
            "devices": lambda: ranked(("deviceCategory",), ("activeUsers",), "activeUsers"),
            "outbound": lambda: self._outbound(start, today),
        })
        totals = got["totals"][0] if got["totals"] else {}
        return {
            "fetched_at": self._now().isoformat(timespec="seconds"),
            "range": {"key": range_key, "start": start.isoformat(), "end": today.isoformat()},
            "site": config.SITE_HOST,
            "timezone": config.TIMEZONE,
            "headline": got["headline"],
            "totals": {"visitors": totals.get("activeUsers", 0), "new_visitors": totals.get("newUsers", 0),
                       "sessions": totals.get("sessions", 0), "views": totals.get("screenPageViews", 0)},
            "series": got["series"],
            "countries": [{"label": r["country"], "code": r["countryId"], "value": r["activeUsers"]}
                          for r in got["countries"]][:TOP["countries"]],
            "country_count": len(got["countries"]),
            # every country, for the map
            "country_map": [{"code": r["countryId"], "label": r["country"], "value": r["activeUsers"]}
                            for r in got["countries"]],
            "cities": [{"label": r["city"], "country": r["country"], "value": r["activeUsers"]}
                       for r in got["cities"]][:TOP["cities"]],
            "pages": [{"label": r["pagePath"], "value": r["screenPageViews"], "visitors": r["activeUsers"]}
                      for r in got["pages"]][:TOP["pages"]],
            "sources": [{"source": r["sessionSource"], "medium": r["sessionMedium"], "value": r["sessions"]}
                        for r in got["sources"]][:TOP["sources"]],
            "devices": [{"label": r["deviceCategory"], "value": r["activeUsers"]} for r in got["devices"]],
            "outbound": got["outbound"][:TOP["outbound"]],
            "outbound_total": sum(r["value"] for r in got["outbound"]),
            "outbound_cutover": config.OUTBOUND_CUTOVER,
        }

    def _headline(self, today: date) -> dict:
        """Visitors and views of today, the last 7 days and the last 30 days."""
        spans = {"today": 1, "last7": 7, "last30": 30}
        rows = self._ga.report({
            "dateRanges": [{"startDate": (today - timedelta(days=n - 1)).isoformat(),
                            "endDate": today.isoformat(), "name": name} for name, n in spans.items()],
            "metrics": _names("activeUsers", "screenPageViews"),
            "dimensionFilter": ON_SITE,
        })
        out = {name: {"visitors": 0, "views": 0} for name in spans}
        for row in rows:
            out[row["dateRange"]] = {"visitors": row["activeUsers"], "views": row["screenPageViews"]}
        return out

    def _series(self, start: date, end: date, monthly: bool) -> dict:
        """Visitors and views per day (per month for the "all" range), gaps filled with 0."""
        unit = "yearMonth" if monthly else "date"
        rows = self._ga.report({"dateRanges": [{"startDate": start.isoformat(), "endDate": end.isoformat()}],
                                "dimensions": _names(unit), "metrics": _names("activeUsers", "screenPageViews"),
                                "dimensionFilter": ON_SITE})
        found = {r[unit]: r for r in rows}
        points = []
        cursor = start.replace(day=1) if monthly else start
        while cursor <= end:
            key = cursor.strftime("%Y%m") if monthly else cursor.strftime("%Y%m%d")
            row = found.get(key, {})
            points.append({"label": cursor.strftime("%Y-%m") if monthly else cursor.isoformat(),
                           "visitors": row.get("activeUsers", 0), "views": row.get("screenPageViews", 0)})
            cursor = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1) if monthly else cursor + timedelta(days=1)
        return {"unit": "month" if monthly else "day", "points": points}

    def _outbound(self, start: date, end: date) -> list[dict]:
        """Clicks on links that leave the site, per (page, link), most clicked first.

        Before config.OUTBOUND_CUTOVER the rows come from GA's built-in `click`
        event (no link text); from that date on, from the site's own
        `outbound_click` event.
        """
        cutover = date.fromisoformat(config.OUTBOUND_CUTOVER)
        jobs = {}
        if start < cutover:
            before = {"startDate": start.isoformat(), "endDate": min(end, cutover - timedelta(days=1)).isoformat()}
            jobs["click"] = lambda: self._ga.report({
                "dateRanges": [before], "dimensions": _names("pagePath", "linkUrl", "outbound"),
                "metrics": _names("eventCount"), "dimensionFilter": _all_of(ON_SITE, _event("click"))})
        if end >= cutover:
            after = {"startDate": max(start, cutover).isoformat(), "endDate": end.isoformat()}
            jobs["outbound_click"] = lambda: self._ga.report({
                "dateRanges": [after], "dimensions": _names("pagePath", "linkUrl", "linkText"),
                "metrics": _names("eventCount"), "dimensionFilter": _all_of(ON_SITE, _event("outbound_click"))})
        got = _fetch_all(jobs)
        merged: dict[tuple, dict] = {}
        for row in got.get("click", []):
            if row["outbound"] != "true":
                continue
            entry = merged.setdefault((row["pagePath"], row["linkUrl"]),
                                      {"page": row["pagePath"], "url": row["linkUrl"], "text": "", "value": 0})
            entry["value"] += row["eventCount"]
        for row in got.get("outbound_click", []):
            entry = merged.setdefault((row["pagePath"], row["linkUrl"]),
                                      {"page": row["pagePath"], "url": row["linkUrl"], "text": "", "value": 0})
            entry["value"] += row["eventCount"]
            if row["linkText"] not in ("", "(not set)"):
                entry["text"] = row["linkText"]
        return sorted(merged.values(), key=lambda e: -e["value"])

    def _now(self) -> datetime:
        return datetime.now(self._tz)
