import type { CircularPathway, MatchedStakeholder, MultimodalAnalysis } from '@circularos/shared';
import { prisma } from '../db/prisma.js';

const DEFAULT_COORDS = { lat: 17.4485, lng: 78.3908 }; // Hyderabad default

const SEED_STAKEHOLDERS = [
  {
    orgName: 'Deccan Appliance & Motor Repair Guild',
    stakeholderType: 'REPAIRER',
    acceptedMaterials: ['electronics', 'appliance', 'copper', 'aluminum', 'motor', 'fan'],
    serviceRadiusKm: 20,
    capacityKg: 300,
    availabilityStatus: 'AVAILABLE',
    locationLabel: 'Madhapur, Hyderabad',
    lat: 17.4483,
    lng: 78.3915,
    verified: true,
  },
  {
    orgName: 'Telangana Authorised E-Waste & Battery Recyclers',
    stakeholderType: 'RECYCLER',
    acceptedMaterials: ['e-waste', 'lithium', 'battery', 'electronics', 'pcb', 'plastic', 'metal'],
    serviceRadiusKm: 40,
    capacityKg: 5000,
    availabilityStatus: 'AVAILABLE',
    locationLabel: 'Jeedimetla Industrial Area',
    lat: 17.5162,
    lng: 78.4451,
    verified: true,
  },
  {
    orgName: 'GreenLoop Paper & Packaging Recovery',
    stakeholderType: 'COLLECTOR',
    acceptedMaterials: ['cardboard', 'paper', 'corrugated', 'packaging', 'wood', 'plastic'],
    serviceRadiusKm: 30,
    capacityKg: 2500,
    availabilityStatus: 'AVAILABLE',
    locationLabel: 'Kukatpally, Hyderabad',
    lat: 17.4948,
    lng: 78.3996,
    verified: true,
  },
  {
    orgName: 'Hyderabad Community Reuse & Skills NGO',
    stakeholderType: 'NGO',
    acceptedMaterials: ['furniture', 'wood', 'textile', 'chair', 'table', 'appliance', 'books'],
    serviceRadiusKm: 25,
    capacityKg: 800,
    availabilityStatus: 'AVAILABLE',
    locationLabel: 'Banjara Hills, Hyderabad',
    lat: 17.4156,
    lng: 78.4347,
    verified: true,
  },
  {
    orgName: 'Circular Craft & Timber Refurbishers',
    stakeholderType: 'REPAIRER',
    acceptedMaterials: ['wood', 'teak', 'furniture', 'chair', 'metal', 'brass'],
    serviceRadiusKm: 25,
    capacityKg: 600,
    availabilityStatus: 'AVAILABLE',
    locationLabel: 'Jubilee Hills, Hyderabad',
    lat: 17.4326,
    lng: 78.4071,
    verified: true,
  },
  {
    orgName: 'Metro Secondary Materials Exchange',
    stakeholderType: 'BUYER',
    acceptedMaterials: ['aluminum', 'copper', 'steel', 'cardboard', 'plastic', 'wood', 'electronics'],
    serviceRadiusKm: 35,
    capacityKg: 4000,
    availabilityStatus: 'AVAILABLE',
    locationLabel: 'Begumpet, Hyderabad',
    lat: 17.4447,
    lng: 78.4664,
    verified: true,
  },
];

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

export async function ensureSeedStakeholders(): Promise<void> {
  const count = await prisma.stakeholderProfile.count();
  if (count === 0) {
    await prisma.stakeholderProfile.createMany({ data: SEED_STAKEHOLDERS });
  }
}

const PATHWAY_TYPE_PREFERENCES: Record<CircularPathway, string[]> = {
  REPAIR: ['REPAIRER'],
  REFURBISH: ['REPAIRER', 'MANUFACTURER'],
  REUSE: ['NGO', 'BUYER'],
  RESELL: ['BUYER'],
  DONATE: ['NGO'],
  EXCHANGE: ['BUYER', 'NGO'],
  REMANUFACTURE: ['MANUFACTURER', 'REPAIRER'],
  RECYCLE: ['RECYCLER', 'COLLECTOR'],
  RESPONSIBLE_DISPOSAL: ['RECYCLER', 'COLLECTOR'],
};

export async function matchLocalStakeholders(params: {
  analysis: MultimodalAnalysis;
  recommendedPathway: CircularPathway;
  userLat?: number | null;
  userLng?: number | null;
  limit?: number;
}): Promise<MatchedStakeholder[]> {
  await ensureSeedStakeholders();
  const stakeholders = await prisma.stakeholderProfile.findMany();

  const originLat = params.userLat ?? DEFAULT_COORDS.lat;
  const originLng = params.userLng ?? DEFAULT_COORDS.lng;

  const itemTokens = [
    ...params.analysis.primaryMaterials,
    ...params.analysis.objects.flatMap((o) => [o.name, o.category, ...o.materials]),
  ]
    .join(' ')
    .toLowerCase();

  const preferredTypes = PATHWAY_TYPE_PREFERENCES[params.recommendedPathway] ?? [];
  const hazards = params.analysis.hazardFlags.filter((h) => h !== 'NONE');

  const scored: MatchedStakeholder[] = stakeholders.map((s) => {
    const distanceKm = haversineKm(originLat, originLng, s.lat, s.lng);
    const reasons: string[] = [];
    let score = 20;

    if (preferredTypes.includes(s.stakeholderType)) {
      score += 35;
      reasons.push(`Aligned with ${params.recommendedPathway} pathway (${s.stakeholderType})`);
    }

    const matchedMaterials = s.acceptedMaterials.filter((m) =>
      itemTokens.includes(m.toLowerCase())
    );
    if (matchedMaterials.length > 0) {
      score += Math.min(30, matchedMaterials.length * 12);
      reasons.push(`Accepts ${matchedMaterials.slice(0, 3).join(', ')}`);
    }

    if (distanceKm <= s.serviceRadiusKm) {
      score += Math.max(5, Math.round(15 * (1 - distanceKm / s.serviceRadiusKm)));
      reasons.push(`Within ${s.serviceRadiusKm}km service radius (${distanceKm}km away)`);
    } else {
      score -= 15;
      reasons.push(`Outside standard ${s.serviceRadiusKm}km radius (${distanceKm}km away)`);
    }

    if (hazards.includes('LITHIUM_BATTERY') && s.stakeholderType === 'RECYCLER') {
      score += 15;
      reasons.push('Authorised for hazardous / e-waste handling');
    }

    if (s.verified) {
      score += 5;
    }

    return {
      id: s.id,
      orgName: s.orgName,
      stakeholderType: s.stakeholderType,
      acceptedMaterials: s.acceptedMaterials,
      locationLabel: s.locationLabel,
      lat: s.lat,
      lng: s.lng,
      distanceKm,
      serviceRadiusKm: s.serviceRadiusKm,
      capacityKg: s.capacityKg,
      availabilityStatus: s.availabilityStatus,
      verified: s.verified,
      matchScore: Math.max(0, Math.min(100, score)),
      matchReasons: reasons.length > 0 ? reasons : ['General local circular partner'],
    };
  });

  return scored
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, params.limit ?? 4);
}
