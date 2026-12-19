import secrets
import string
from datetime import datetime, timezone
from typing import Dict, List


def new_id(prefix: str = "cm") -> str:
    alphabet = string.ascii_lowercase + string.digits
    return prefix + "".join(secrets.choice(alphabet) for _ in range(20))


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


SEED_STAKEHOLDERS: List[dict] = [
    {
        "id": "stk_deccan_repair",
        "orgName": "Deccan Appliance & Motor Repair Guild",
        "stakeholderType": "REPAIRER",
        "acceptedMaterials": ["electronics", "appliance", "copper", "aluminum", "motor", "fan"],
        "serviceRadiusKm": 20.0,
        "capacityKg": 300.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Madhapur, Hyderabad",
        "lat": 17.4483,
        "lng": 78.3915,
        "verified": True,
    },
    {
        "id": "stk_telangana_ewaste",
        "orgName": "Telangana Authorised E-Waste & Battery Recyclers",
        "stakeholderType": "RECYCLER",
        "acceptedMaterials": ["e-waste", "lithium", "battery", "electronics", "pcb", "plastic", "metal"],
        "serviceRadiusKm": 40.0,
        "capacityKg": 5000.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Jeedimetla Industrial Area",
        "lat": 17.5162,
        "lng": 78.4451,
        "verified": True,
    },
    {
        "id": "stk_greenloop_paper",
        "orgName": "GreenLoop Paper & Packaging Recovery",
        "stakeholderType": "COLLECTOR",
        "acceptedMaterials": ["cardboard", "paper", "corrugated", "packaging", "wood", "plastic"],
        "serviceRadiusKm": 30.0,
        "capacityKg": 2500.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Kukatpally, Hyderabad",
        "lat": 17.4948,
        "lng": 78.3996,
        "verified": True,
    },
    {
        "id": "stk_hyd_ngo",
        "orgName": "Hyderabad Community Reuse & Skills NGO",
        "stakeholderType": "NGO",
        "acceptedMaterials": ["furniture", "wood", "textile", "chair", "table", "appliance", "books"],
        "serviceRadiusKm": 25.0,
        "capacityKg": 800.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Banjara Hills, Hyderabad",
        "lat": 17.4156,
        "lng": 78.4347,
        "verified": True,
    },
    {
        "id": "stk_craft_timber",
        "orgName": "Circular Craft & Timber Refurbishers",
        "stakeholderType": "REPAIRER",
        "acceptedMaterials": ["wood", "teak", "furniture", "chair", "metal", "brass"],
        "serviceRadiusKm": 25.0,
        "capacityKg": 600.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Jubilee Hills, Hyderabad",
        "lat": 17.4326,
        "lng": 78.4071,
        "verified": True,
    },
    {
        "id": "stk_metro_exchange",
        "orgName": "Metro Secondary Materials Exchange",
        "stakeholderType": "BUYER",
        "acceptedMaterials": ["aluminum", "copper", "steel", "cardboard", "plastic", "wood", "electronics"],
        "serviceRadiusKm": 35.0,
        "capacityKg": 4000.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Begumpet, Hyderabad",
        "lat": 17.4447,
        "lng": 78.4664,
        "verified": True,
    },
]


class MemoryStore:
    def __init__(self) -> None:
        self.investigations: Dict[str, dict] = {}
        self.listings: Dict[str, dict] = {}
        self.stakeholders: List[dict] = [dict(s) for s in SEED_STAKEHOLDERS]
        self.issues: List[dict] = [
            {
                "id": "iss_seed_1",
                "issueType": "DUMPING",
                "description": "Recurring construction & packaging waste pile near Nala road corner",
                "locationLabel": "Madhapur Sector 2",
                "lat": 17.449,
                "lng": 78.391,
                "status": "OPEN",
            },
            {
                "id": "iss_seed_2",
                "issueType": "HAZARD",
                "description": "Discarded fluorescent tubes and small batteries beside transformer",
                "locationLabel": "Kukatpally Phase 3",
                "lat": 17.495,
                "lng": 78.4,
                "status": "OPEN",
            },
        ]
        self.demands: List[dict] = [
            {
                "id": "dem_seed_1",
                "businessName": "Deccan Pulp & Packaging Mill",
                "materialCategory": "Corrugated Cardboard & Kraft Paper",
                "quantityNeededKg": 1200,
                "maxPricePerKg": 20,
                "locationLabel": "Jeedimetla Industrial Area",
                "lat": 17.5162,
                "lng": 78.4451,
                "active": True,
            },
            {
                "id": "dem_seed_2",
                "businessName": "Hyderabad ReCraft Timber Works",
                "materialCategory": "Reclaimed Teak & Hardwood",
                "quantityNeededKg": 400,
                "maxPricePerKg": 110,
                "locationLabel": "Jubilee Hills",
                "lat": 17.4326,
                "lng": 78.4071,
                "active": True,
            },
        ]


store = MemoryStore()
