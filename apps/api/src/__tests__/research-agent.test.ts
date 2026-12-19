import { describe, expect, it } from 'vitest';
import { ResearchReportSchema } from '@circularos/shared';
import { enforceResearchSafety } from '../services/researchAgent.js';

describe('Phase 4: Research & Diagnostics Safety', () => {
  it('blocks DIY repair and enforces specialist handling when LITHIUM_BATTERY hazard is present', () => {
    const baseReport = ResearchReportSchema.parse({
      productSpecsSummary: '18V Li-ion drill battery pack',
      repairDiagnostics: {
        possibleFaults: ['Dead cell'],
        repairComplexity: 'MEDIUM',
        diySafe: true,
        safeSteps: ['Open casing with screwdriver'],
        estimatedPartsCostUsd: 20,
        estimatedLabourCostUsd: 30,
        qualifiedTechnicianRecommended: false,
        safetyPrecautions: 'Wear gloves',
      },
      marketIntelligence: {
        secondHandValueRangeUsd: '$15 - $25',
        replacementCostRangeUsd: '$60 - $80',
        recoverableMaterialValueUsd: '$2 - $4',
        demandLevel: 'LOW',
        estimatedTransportCostUsd: 5,
        marketNotes: 'Recycle cells via authorised e-waste drop-off.',
      },
      localServiceTypes: ['Authorised E-Waste Recycler'],
      citations: [],
      researchedAt: new Date().toISOString(),
      provider: 'groq-reasoning',
      groundingUsed: false,
    });

    const hardened = enforceResearchSafety(baseReport, {
      summary: 'Swollen 18V Li-ion battery',
      objects: [
        {
          name: 'Battery Pack',
          category: 'Electronics',
          estimatedQuantity: 1,
          materials: ['Lithium-ion'],
          visibleDamage: ['Swollen'],
          confidence: 0.9,
        },
      ],
      primaryMaterials: ['Lithium-ion'],
      conditionGrade: 'SEVERELY_DAMAGED',
      conditionRationale: 'Swollen casing',
      detectedFacts: ['Swollen casing'],
      assumptionsAndEstimates: [],
      hazardFlags: ['LITHIUM_BATTERY'],
      safetyNotice: 'Fire hazard',
      clarifyingQuestions: [],
      overallConfidence: 0.9,
    });

    expect(hardened.repairDiagnostics.diySafe).toBe(false);
    expect(hardened.repairDiagnostics.repairComplexity).toBe('SPECIALIST_ONLY');
    expect(hardened.repairDiagnostics.qualifiedTechnicianRecommended).toBe(true);
    expect(hardened.repairDiagnostics.safetyPrecautions).toContain('LITHIUM_BATTERY');
  });
});
