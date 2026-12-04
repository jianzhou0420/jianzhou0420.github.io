"""Turn the Natural Earth country boundaries into the map file the page draws.

    python -I build_map.py

Input:  data/natural_earth/ne_110m_admin_0_countries.geojson  (public domain,
        from github.com/nvkelso/natural-earth-vector, fetched 2026-12-04)
Output: static/world.json  {width, height, countries: [{code, name, d}], points: {code: [x, y]}}

Countries are projected with the Equal Earth projection and written as SVG path
data. Places too small to have a shape at the 110m scale get a point instead, so
their visitors can still be drawn as a dot.
"""

import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "data" / "natural_earth" / "ne_110m_admin_0_countries.geojson"
TARGET = HERE / "static" / "world.json"

WIDTH = 1000
SKIP = {"AQ"}  # Antarctica: no visitors, and it takes a fifth of the height

# (longitude, latitude) of places without a shape in the 110m data.
SMALL_PLACES = {
    "SG": (103.82, 1.35), "HK": (114.17, 22.32), "MO": (113.55, 22.20), "BH": (50.55, 26.07),
    "MT": (14.45, 35.90), "MU": (57.55, -20.25), "MV": (73.22, 3.20), "LI": (9.55, 47.16),
    "MC": (7.42, 43.74), "AD": (1.52, 42.51), "SM": (12.46, 43.94), "BB": (-59.54, 13.19),
    "SC": (55.45, -4.68), "CV": (-23.60, 15.10), "KM": (43.33, -11.65), "GU": (144.79, 13.44),
    "RE": (55.53, -21.12), "MQ": (-61.02, 14.64), "GP": (-61.55, 16.25), "CW": (-68.99, 12.17),
    "AW": (-69.97, 12.52), "BM": (-64.75, 32.31), "KY": (-81.25, 19.31), "JE": (-2.13, 49.21),
    "GG": (-2.58, 49.45), "IM": (-4.55, 54.24), "GI": (-5.35, 36.14), "FO": (-6.91, 61.89),
    "LC": (-60.98, 13.91), "GD": (-61.68, 12.12), "AG": (-61.80, 17.06), "DM": (-61.37, 15.41),
    "VC": (-61.20, 13.25), "KN": (-62.78, 17.36), "TO": (-175.20, -21.18), "WS": (-172.10, -13.76),
    "PF": (-149.41, -17.68), "NC": (165.62, -21.30), "ST": (6.61, 0.19), "PS": (35.23, 31.95),
}

A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
ROOT3 = math.sqrt(3)


def equal_earth(lon: float, lat: float) -> tuple[float, float]:
    theta = math.asin(ROOT3 / 2 * math.sin(math.radians(lat)))
    t2 = theta * theta
    t6 = t2 * t2 * t2
    x = 2 * ROOT3 * math.radians(lon) * math.cos(theta) / (3 * (9 * A4 * t6 * t2 + 7 * A3 * t6 + 3 * A2 * t2 + A1))
    y = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
    return x, y


X_MAX = equal_earth(180, 0)[0]
Y_TOP = equal_earth(0, 84)[1]
Y_BOTTOM = equal_earth(0, -58)[1]
SCALE = WIDTH / (2 * X_MAX)
HEIGHT = round((Y_TOP - Y_BOTTOM) * SCALE)


def to_page(lon: float, lat: float) -> tuple[float, float]:
    x, y = equal_earth(lon, lat)
    return round((x + X_MAX) * SCALE, 1), round((Y_TOP - y) * SCALE, 1)


def ring_path(ring: list) -> str:
    points = [to_page(lon, lat) for lon, lat in ring]
    steps = [f"M{points[0][0]} {points[0][1]}"]
    last = points[0]
    for point in points[1:]:
        if point != last:
            steps.append(f"L{point[0]} {point[1]}")
            last = point
    return "".join(steps) + "Z"


def main() -> None:
    features = json.loads(SOURCE.read_text(encoding="utf-8"))["features"]
    countries = []
    for feature in features:
        props = feature["properties"]
        code = props.get("ISO_A2_EH") or "-99"
        if code == "-99":
            code = props.get("ISO_A2") or "-99"
        if code in SKIP:
            continue
        geometry = feature["geometry"]
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        path = "".join(ring_path(ring) for polygon in polygons for ring in polygon)
        countries.append({"code": "" if code == "-99" else code, "name": props["NAME"], "d": path})
    drawn = {c["code"] for c in countries}
    points = {code: list(to_page(*lonlat)) for code, lonlat in SMALL_PLACES.items() if code not in drawn}
    TARGET.write_text(json.dumps({"width": WIDTH, "height": HEIGHT, "countries": countries, "points": points},
                                 ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{TARGET.name}: {len(countries)} countries, {len(points)} points, "
          f"{WIDTH}x{HEIGHT}, {TARGET.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
