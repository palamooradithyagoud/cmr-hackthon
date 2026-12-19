import { z } from 'zod';

export const AGENT_NAME = 'Chitti' as const;
export const PLATFORM_NAME = 'CircularOS' as const;
export const PLATFORM_TAGLINE = 'Give Every Resource Its Next Useful Life.' as const;

export const USER_ROLES = [
  'USER',
  'BUSINESS',
  'COLLECTOR',
  'MUNICIPAL',
  'RESEARCHER',
  'ADMIN',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const PUBLIC_REGISTRATION_ROLES = [
  'USER',
  'BUSINESS',
  'COLLECTOR',
  'MUNICIPAL',
  'RESEARCHER',
] as const;

export const CIRCULAR_PATHWAYS = [
  'REPAIR',
  'REUSE',
  'REFURBISH',
  'RESELL',
  'DONATE',
  'EXCHANGE',
  'REMANUFACTURE',
  'RECYCLE',
  'RESPONSIBLE_DISPOSAL',
] as const;

export type CircularPathway = (typeof CIRCULAR_PATHWAYS)[number];

export const INVESTIGATION_STATES = [
  'INTAKE',
  'IDENTIFYING',
  'CLARIFYING',
  'RESEARCHING',
  'EVALUATING',
  'AWAITING_APPROVAL',
  'EXECUTING',
  'VERIFIED',
  'FAILED',
] as const;

export type InvestigationState = (typeof INVESTIGATION_STATES)[number];

export const RegisterSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().min(2).max(100),
  role: z.enum(PUBLIC_REGISTRATION_ROLES).default('USER'),
  locationLabel: z.string().max(160).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type LoginInput = z.infer<typeof LoginSchema>;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  locationLabel: string | null;
  lat: number | null;
  lng: number | null;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

// ==========================================
// Phase 2: Multimodal Intelligence Schemas
// ==========================================

export const CONDITION_GRADES = [
  'EXCELLENT',
  'GOOD',
  'FAIR',
  'DAMAGED_REPAIRABLE',
  'SEVERELY_DAMAGED',
  'UNKNOWN',
] as const;

export type ConditionGrade = (typeof CONDITION_GRADES)[number];

export const HAZARD_CATEGORIES = [
  'NONE',
  'LITHIUM_BATTERY',
  'ELECTRICAL',
  'CHEMICAL',
  'SHARP_GLASS_OR_METAL',
  'PRESSURIZED',
  'E_WASTE',
] as const;

export type HazardCategory = (typeof HAZARD_CATEGORIES)[number];

export const DetectedObjectSchema = z.object({
  name: z.string().min(1),
  category: z.string().min(1),
  estimatedQuantity: z.number().int().min(1).default(1),
  materials: z.array(z.string()).min(1),
  visibleDamage: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
});

export const MultimodalAnalysisSchema = z.object({
  summary: z.string().min(1),
  objects: z.array(DetectedObjectSchema).min(1),
  primaryMaterials: z.array(z.string()).min(1),
  conditionGrade: z.enum(CONDITION_GRADES),
  conditionRationale: z.string().min(1),
  detectedFacts: z.array(z.string()).min(1),
  assumptionsAndEstimates: z.array(z.string()).default([]),
  hazardFlags: z.array(z.enum(HAZARD_CATEGORIES)).default(['NONE']),
  safetyNotice: z.string().nullable().default(null),
  clarifyingQuestions: z.array(z.string()).max(5).default([]),
  overallConfidence: z.number().min(0).max(1),
});

export type MultimodalAnalysis = z.infer<typeof MultimodalAnalysisSchema>;

export const ClarifyAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        question: z.string().min(1),
        answer: z.string().min(1).max(1000),
      })
    )
    .min(1),
});

export type ClarifyAnswersInput = z.infer<typeof ClarifyAnswersSchema>;

// ==========================================
// Phase 3: Circular Decision Engine Types
// ==========================================

export interface PathwayOption {
  pathway: CircularPathway;
  label: string;
  feasible: boolean;
  score: number; // 0-100
  estimatedGrossValue: number;
  estimatedCost: number;
  estimatedTransportCost: number;
  netRecoveryValue: number;
  co2AvoidedKg: number;
  rationale: string;
  safetyWarning?: string;
}

export interface DecisionRanking {
  recommendedPathway: CircularPathway;
  repairVsReplaceVerdict: 'REPAIR_RECOMMENDED' | 'REPLACE_OR_RECYCLE' | 'REUSE_DIRECTLY' | 'HAZARD_DISPOSAL';
  estimatedReplacementCost: number;
  pathways: PathwayOption[];
  explanation: string;
  uncertaintyNote: string;
  generatedAt: string;
}

// ==========================================
// Phase 4: Research & Specialist Agent Schemas
// ==========================================

export const ResearchCitationSchema = z.object({
  title: z.string().min(1),
  url: z.string().url(),
  accessedAt: z.string(),
});

export const RepairDiagnosticsSchema = z.object({
  possibleFaults: z.array(z.string()).default([]),
  repairComplexity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'SPECIALIST_ONLY']),
  diySafe: z.boolean(),
  safeSteps: z.array(z.string()).default([]),
  estimatedPartsCostUsd: z.number().min(0),
  estimatedLabourCostUsd: z.number().min(0),
  qualifiedTechnicianRecommended: z.boolean(),
  safetyPrecautions: z.string().min(1),
});

export const MarketIntelligenceSchema = z.object({
  secondHandValueRangeUsd: z.string().min(1),
  replacementCostRangeUsd: z.string().min(1),
  recoverableMaterialValueUsd: z.string().min(1),
  demandLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  estimatedTransportCostUsd: z.number().min(0),
  marketNotes: z.string().min(1),
});

export const ResearchReportSchema = z.object({
  productSpecsSummary: z.string().min(1),
  repairDiagnostics: RepairDiagnosticsSchema,
  marketIntelligence: MarketIntelligenceSchema,
  localServiceTypes: z.array(z.string()).default([]),
  citations: z.array(ResearchCitationSchema).default([]),
  researchedAt: z.string(),
  provider: z.enum(['gemini-grounded', 'groq-reasoning', 'gemini-reasoning', 'nvidia-nemotron']),
  groundingUsed: z.boolean(),
});

export type ResearchReport = z.infer<typeof ResearchReportSchema>;

// ==========================================
// Phase 5: Stakeholder & Marketplace Types
// ==========================================

export interface MatchedStakeholder {
  id: string;
  orgName: string;
  stakeholderType: string;
  acceptedMaterials: string[];
  locationLabel: string;
  lat: number;
  lng: number;
  distanceKm: number;
  serviceRadiusKm: number;
  capacityKg: number;
  availabilityStatus: string;
  verified: boolean;
  matchScore: number;
  matchReasons: string[];
}

