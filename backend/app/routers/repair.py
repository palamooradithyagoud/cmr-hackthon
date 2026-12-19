import asyncio
import math
from urllib.parse import quote_plus

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.auth import CurrentUser, get_current_user
from app.config import settings
from app.schemas import RepairSearchResponse, RepairShopOut

router = APIRouter(prefix="/api/repair", tags=["repair"])

OVERPASS_URLS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
PHOTON_URL = "https://photon.komoot.io/api/"
RADII_METERS = [1000, 3000, 5000, 10000]  # 1 km -> 3 km -> 5 km -> 10 km


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def _classify_repair_service(item_name: str, problem: str) -> tuple[str, list[tuple[str, str]]]:
    text = f"{item_name} {problem}".lower()
    if any(k in text for k in ("phone", "mobile", "iphone", "android", "screen", "smartphone")):
        return "Mobile & Smartphone Repair", [
            ("shop", "mobile_phone"),
            ("craft", "electronics_repair"),
        ]
    if any(k in text for k in ("laptop", "computer", "pc", "desktop", "keyboard", "monitor")):
        return "Computer & Laptop Repair", [
            ("shop", "computer"),
            ("craft", "electronics_repair"),
        ]
    if any(k in text for k in ("chair", "table", "sofa", "wood", "bed", "cupboard", "furniture")):
        return "Furniture & Carpentry Repair", [
            ("craft", "carpenter"),
            ("shop", "furniture"),
        ]
    if any(k in text for k in ("cycle", "bicycle")):
        return "Bicycle Repair", [("shop", "bicycle")]
    if any(k in text for k in ("car", "bike", "scooter", "motorcycle", "tyre", "engine")):
        return "Auto & Two-Wheeler Repair", [
            ("shop", "car_repair"),
            ("shop", "motorcycle_repair"),
        ]
    if any(k in text for k in ("shoe", "sandal", "bag", "zip", "leather")):
        return "Shoe & Leather Repair", [("craft", "shoemaker")]
    if any(k in text for k in ("watch", "clock")):
        return "Watch & Clock Repair", [("craft", "watchmaker")]

    return "Appliance & Electronics Repair", [
        ("craft", "electronics_repair"),
        ("shop", "appliance"),
        ("shop", "electronics"),
        ("craft", "electrician"),
    ]


def _format_osm_address(tags: dict, fallback_area: str) -> str:
    if tags.get("addr:full"):
        return tags["addr:full"]
    parts = [
        tags.get("addr:housename"),
        tags.get("addr:housenumber"),
        tags.get("addr:street"),
        tags.get("addr:suburb") or tags.get("addr:neighbourhood"),
        tags.get("addr:city") or tags.get("addr:town") or tags.get("addr:village"),
        tags.get("addr:postcode"),
    ]
    cleaned = [p.strip() for p in parts if isinstance(p, str) and p.strip()]
    if cleaned:
        return ", ".join(cleaned)
    return fallback_area or "Nearby locality (see coordinates)"


async def _geocode_location(query: str) -> tuple[float, float, str]:
    headers = {"User-Agent": "LoopLocal-CircularEconomy/1.0"}
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            NOMINATIM_URL,
            params={"q": query, "format": "json", "limit": 1},
            headers=headers,
        )
        resp.raise_for_status()
        results = resp.json()
    if not results:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Could not find location '{query}'. Try a nearby city or area name.",
        )
    hit = results[0]
    return float(hit["lat"]), float(hit["lon"]), hit.get("display_name", query)


async def _query_overpass(
    lat: float, lng: float, radius_m: int, tag_filters: list[tuple[str, str]]
) -> list[dict]:
    clauses = [f'node["{k}"="{v}"](around:{radius_m},{lat},{lng});' for k, v in tag_filters]
    query = f"[out:json][timeout:18];({''.join(clauses)});out 25;"
    headers = {"User-Agent": "LoopLocal-CircularEconomy/1.0"}

    for endpoint in OVERPASS_URLS:
        try:
            async with httpx.AsyncClient(timeout=22.0) as client:
                resp = await client.post(endpoint, data={"data": query}, headers=headers)
                resp.raise_for_status()
                return resp.json().get("elements", [])
        except Exception:
            continue
    return []


async def _reverse_geocode_area(lat: float, lng: float) -> str:
    headers = {"User-Agent": "LoopLocal-CircularEconomy/1.0"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                NOMINATIM_REVERSE_URL,
                params={"lat": lat, "lon": lng, "format": "json"},
                headers=headers,
            )
            resp.raise_for_status()
            addr = resp.json().get("address") or {}
            for key in ("suburb", "neighbourhood", "town", "village", "city_district", "city"):
                if addr.get(key):
                    return str(addr[key])
    except Exception:
        pass
    return ""


async def _fallback_nominatim_shops(
    lat: float, lng: float, service_label: str, _area_name: str = ""
) -> list[RepairShopOut]:
    """Reliable fallback using Nominatim bounded search with polite rate-limiting."""
    headers = {"User-Agent": "LoopLocal-CircularEconomy/1.0"}
    delta = 0.14  # ~15 km box
    viewbox = f"{lng - delta},{lat + delta},{lng + delta},{lat - delta}"
    keyword = service_label.split("&")[0].strip().lower()
    queries = [
        f"{keyword} repair" if "repair" not in keyword else keyword,
        "electronics",
        "repair shop",
    ]

    seen: set[str] = set()
    shops: list[RepairShopOut] = []
    async with httpx.AsyncClient(timeout=12.0) as client:
        for idx, q in enumerate(queries):
            if idx > 0:
                await asyncio.sleep(0.6)
            try:
                resp = await client.get(
                    NOMINATIM_URL,
                    params={
                        "q": q,
                        "format": "json",
                        "limit": 12,
                        "viewbox": viewbox,
                        "bounded": 1,
                    },
                    headers=headers,
                )
                resp.raise_for_status()
                for row in resp.json():
                    rlat, rlng = float(row["lat"]), float(row["lon"])
                    display = row.get("display_name", "")
                    name = display.split(",")[0].strip() or "Repair Shop"
                    if name.lower() in seen:
                        continue
                    seen.add(name.lower())
                    dist = _haversine_km(lat, lng, rlat, rlng)
                    shops.append(
                        RepairShopOut(
                            name=name,
                            address=display,
                            phone=None,
                            category=service_label,
                            distance_km=dist,
                            google_maps_url=(
                                f"https://www.google.com/maps/search/?api=1&query={quote_plus(display)}"
                            ),
                        )
                    )
                if len(shops) >= 6:
                    break
            except Exception:
                continue

    shops.sort(key=lambda s: s.distance_km)
    return shops


async def _search_google_places(
    lat: float, lng: float, radius_m: int, service_label: str
) -> list[RepairShopOut]:
    url = "https://places.googleapis.com/v1/places:searchText"
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": settings.google_maps_api_key,
        "X-Goog-FieldMask": (
            "places.displayName,places.formattedAddress,"
            "places.nationalPhoneNumber,places.location,places.googleMapsUri"
        ),
    }
    payload = {
        "textQuery": service_label,
        "locationBias": {
            "circle": {
                "center": {"latitude": lat, "longitude": lng},
                "radius": float(radius_m),
            }
        },
        "maxResultCount": 12,
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(url, headers=headers, json=payload)
        resp.raise_for_status()
        places = resp.json().get("places", [])

    shops: list[RepairShopOut] = []
    for p in places:
        loc = p.get("location") or {}
        plat, plng = loc.get("latitude"), loc.get("longitude")
        if plat is None or plng is None:
            continue
        dist = _haversine_km(lat, lng, plat, plng)
        if dist > (radius_m / 1000.0) * 1.25:
            continue
        name = (p.get("displayName") or {}).get("text") or "Repair Shop"
        shops.append(
            RepairShopOut(
                name=name,
                address=p.get("formattedAddress") or "Address unavailable",
                phone=p.get("nationalPhoneNumber"),
                category=service_label,
                distance_km=dist,
                google_maps_url=p.get("googleMapsUri")
                or f"https://www.google.com/maps/search/?api=1&query={quote_plus(name)}+{plat},{plng}",
            )
        )
    shops.sort(key=lambda s: s.distance_km)
    return shops


@router.post("/find-shops", response_model=RepairSearchResponse)
async def find_repair_shops(
    item_name: str = Form(..., min_length=2, max_length=120),
    problem_description: str = Form(..., min_length=3, max_length=1000),
    lat: float | None = Form(default=None),
    lng: float | None = Form(default=None),
    location_text: str | None = Form(default=None),
    image: UploadFile | None = File(default=None),
    _user: CurrentUser = Depends(get_current_user),
):
    if image is not None and image.filename:
        if image.content_type and not image.content_type.startswith("image/"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please upload a valid image file.",
            )

    location_label = "Current GPS Location"
    if lat is None or lng is None:
        if not location_text or not location_text.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please allow location access or enter your area/city name.",
            )
        lat, lng, location_label = await _geocode_location(location_text.strip())
    elif location_text and location_text.strip():
        location_label = location_text.strip()

    service_label, primary_tags = _classify_repair_service(item_name, problem_description)
    broad_repair_tags = [
        ("craft", "electronics_repair"),
        ("craft", "carpenter"),
        ("craft", "electrician"),
        ("shop", "appliance"),
        ("shop", "electronics"),
        ("shop", "mobile_phone"),
        ("shop", "computer"),
        ("shop", "repair"),
    ]

    found_shops: list[RepairShopOut] = []
    chosen_radius_m = RADII_METERS[0]

    if settings.google_maps_api_key:
        for radius_m in RADII_METERS:
            chosen_radius_m = radius_m
            found_shops = await _search_google_places(lat, lng, radius_m, service_label)
            if len(found_shops) >= 3:
                break
    else:
        # Single 15km Overpass node query, then bucket by 1km -> 3km -> 5km -> 10km -> 15km
        elements = await _query_overpass(lat, lng, 15000, primary_tags)
        if not elements:
            elements = await _query_overpass(lat, lng, 15000, broad_repair_tags)

        seen_names: set[str] = set()
        all_parsed: list[RepairShopOut] = []
        for el in elements:
            tags = el.get("tags") or {}
            name = (tags.get("name") or "").strip()
            if not name or name.lower() in seen_names:
                continue
            seen_names.add(name.lower())

            el_lat = el.get("lat") or (el.get("center") or {}).get("lat")
            el_lng = el.get("lon") or (el.get("center") or {}).get("lon")
            if el_lat is None or el_lng is None:
                continue

            dist = _haversine_km(lat, lng, float(el_lat), float(el_lng))
            phone = tags.get("phone") or tags.get("contact:phone")
            addr = _format_osm_address(tags, location_label)
            maps_url = (
                f"https://www.google.com/maps/search/?api=1&query="
                f"{quote_plus(f'{name} {addr}')}"
            )
            all_parsed.append(
                RepairShopOut(
                    name=name,
                    address=addr,
                    phone=phone,
                    category=service_label,
                    distance_km=dist,
                    google_maps_url=maps_url,
                )
            )

        if not all_parsed:
            all_parsed = await _fallback_nominatim_shops(
                lat, lng, service_label, location_text.strip() if location_text else ""
            )

        all_parsed.sort(key=lambda s: s.distance_km)
        for radius_m in RADII_METERS:
            chosen_radius_m = radius_m
            within = [s for s in all_parsed if s.distance_km <= radius_m / 1000.0]
            if len(within) >= 3:
                found_shops = within
                break
        if not found_shops:
            found_shops = all_parsed
            if found_shops:
                max_km = max(s.distance_km for s in found_shops)
                chosen_radius_m = max(1000, int(math.ceil(max_km)) * 1000)

    return RepairSearchResponse(
        item_name=item_name.strip(),
        detected_service=service_label,
        search_radius_km=chosen_radius_m // 1000,
        location_label=location_label,
        shops=found_shops[:15],
    )
