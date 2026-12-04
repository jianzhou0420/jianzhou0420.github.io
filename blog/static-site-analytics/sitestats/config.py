"""Settings of the stats page. Fill in the five values marked "yours"; nothing secret lives here."""

from pathlib import Path

# The numeric id of your GA4 property (GA: Admin > Property details). Not the
# measurement id that starts with "G-".
PROPERTY_ID = "123456789"  # yours

# JSON key of a service account that is a Viewer on the property.
# Keep it outside every repository, readable only by you (chmod 600).
KEY_FILE = Path.home() / ".config" / "sitestats" / "ga-reader.json"

# Hits are counted only when they happened on this host.
SITE_HOST = "me.github.io"  # yours

# The reporting time zone of the property (GA: Admin > Property details).
# "Today" on the page follows it.
TIMEZONE = "UTC"  # yours

# The month your GA tag went onto the site; the start of the "all" range.
FIRST_DATE = "2024-01-01"  # yours

# The first full day the loader (loader/analytics.js) was live on your site.
# Before this date outbound clicks are read from GA's built-in `click` event
# (recorded when Enhanced measurement is on), from this date on from the
# loader's own `outbound_click` event. Both fire for the same click, so each
# side of the date reads only one of them.
OUTBOUND_CUTOVER = "2024-01-01"  # yours

# The page is served on this machine only. It has no login of its own; do not
# bind it to a public address.
HOST = "127.0.0.1"
PORT = 8137

# Seconds an answer is kept in memory before GA is asked again.
STATS_TTL = 600
REALTIME_TTL = 30
