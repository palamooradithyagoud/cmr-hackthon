import type {
  CircularPathway,
  DecisionRanking,
  MultimodalAnalysis,
  PathwayOption,
} from '@circularos/shared';

const CATEGORY_BASE_REPLACEMENT_INR: Record<string, number> = {
  electronics: 14000,
  appliance: 8500,
  tool: 5500,
  furniture: 12000,
  textile: 2500,
  packaging: 800,
  metal: 3500,
  general: 4500,
};

function estimateReplacementCost(analysis: MultimodalAnalysis): number {
  const cat = (analysis.objects[0]?.category ?? 'general').toLowerCase();
  for (const [key, val] of Object.entries(CATEGORY_BASE_REPLACEMENT_INR)) {
    if (cat.includes(key)) return val;
  }
  return CATEGORY_BASE_REPLACEMENT_INR.general;
}

export function evaluateCircularPathways(analysis: MultimodalAnalysis): DecisionRanking {
  const hazards = analysis.hazardFlags.filter((h) => h !== 'NONE');
  const hasCriticalHazard =
    hazards.includes('LITHIUM_BATTERY') ||
    hazards.includes('CHEMICAL') ||
    hazards.includes('PRESSURIZED');
  const replacementCost = estimateReplacementCost(analysis);
  const qty = Math.max(1, analysis.objects.reduce((acc, o) => acc + o.estimatedQuantity, 0));

  const cond = analysis.conditionGrade;
  const isFunctional = cond === 'EXCELLENT' || cond === 'GOOD';
  const isFair = cond === 'FAIR';
  const isRepairable = cond === 'DAMAGED_REPAIRABLE';
  const isSevere = cond === 'SEVERELY_DAMAGED';

  const materialsText = analysis.primaryMaterials.join(', ').toLowerCase();
  const hasHighValueMetal =
    materialsText.includes('copper') ||
    materialsText.includes('aluminum') ||
    materialsText.includes('steel') ||
    materialsText.includes('brass');

  const scrapGross = (hasHighValueMetal ? 900 : 250) * qty;
  const resaleGross = isFunctional
    ? Math.round(replacementCost * 0.55 * qty)
    : isFair
      ? Math.round(replacementCost * 0.35 * qty)
      : isRepairable
        ? Math.round(replacementCost * 0.25 * qty)
        : 0;

  const repairCost = isRepairable
    ? Math.round(replacementCost * 0.28 * qty)
    : isFair
      ? Math.round(replacementCost * 0.15 * qty)
      : Math.round(replacementCost * 0.75 * qty);

  const transportStd = 200;
  const transportHeavy = 350;

  const candidates: PathwayOption[] = [
    {
      pathway: 'REUSE',
      label: 'Direct Reuse',
      feasible: isFunctional || isFair,
      score: isFunctional ? 92 : isFair ? 78 : 15,
      estimatedGrossValue: replacementCost * qty,
      estimatedCost: 0,
      estimatedTransportCost: 0,
      netRecoveryValue: replacementCost * qty,
      co2AvoidedKg: Number((12.5 * qty).toFixed(1)),
      rationale:
        isFunctional || isFair
          ? 'Item appears usable as-is, avoiding new manufacturing with zero processing cost.'
          : 'Visible damage limits immediate direct reuse without repair.',
    },
    {
      pathway: 'REPAIR',
      label: 'Repair & Restore',
      feasible: (isRepairable || isFair) && !hasCriticalHazard,
      score: hasCriticalHazard ? 12 : isRepairable ? 90 : isFair ? 76 : isSevere ? 20 : 40,
      estimatedGrossValue: Math.round(replacementCost * 0.75 * qty),
      estimatedCost: repairCost,
      estimatedTransportCost: transportStd,
      netRecoveryValue: Math.round(replacementCost * 0.75 * qty) - repairCost - transportStd,
      co2AvoidedKg: Number((10.8 * qty).toFixed(1)),
      rationale: hasCriticalHazard
        ? 'DIY repair blocked due to hazardous components; use an authorised technician or facility.'
        : isRepairable
          ? `Estimated repair (~₹${repairCost.toLocaleString('en-IN')}) is significantly lower than replacement (~₹${(replacementCost * qty).toLocaleString('en-IN')}).`
          : 'Repair is less economical than direct reuse or recycling for current condition.',
      safetyWarning: hasCriticalHazard
        ? `Hazard detected (${hazards.join(', ')}). Do not attempt unsafe DIY disassembly.`
        : undefined,
    },
    {
      pathway: 'REFURBISH',
      label: 'Professional Refurbish',
      feasible: (isRepairable || isFair) && !isSevere,
      score: isRepairable ? 82 : isFair ? 74 : 25,
      estimatedGrossValue: Math.round(replacementCost * 0.65 * qty),
      estimatedCost: Math.round(repairCost * 1.15),
      estimatedTransportCost: transportHeavy,
      netRecoveryValue:
        Math.round(replacementCost * 0.65 * qty) - Math.round(repairCost * 1.15) - transportHeavy,
      co2AvoidedKg: Number((9.6 * qty).toFixed(1)),
      rationale: 'Certified refurbishment restores warranty-grade reliability and extends lifespan.',
    },
    {
      pathway: 'RESELL',
      label: 'Second-Hand Resale',
      feasible: isFunctional || isFair || isRepairable,
      score: isFunctional ? 86 : isFair ? 80 : isRepairable ? 58 : 10,
      estimatedGrossValue: resaleGross,
      estimatedCost: 0,
      estimatedTransportCost: transportStd,
      netRecoveryValue: resaleGross - transportStd,
      co2AvoidedKg: Number((8.5 * qty).toFixed(1)),
      rationale: 'Strong secondary-market demand recovers immediate cash value while keeping item in circulation.',
    },
    {
      pathway: 'DONATE',
      label: 'Community / NGO Donation',
      feasible: isFunctional || isFair,
      score: isFunctional ? 80 : isFair ? 75 : 15,
      estimatedGrossValue: Math.round(replacementCost * 0.4 * qty),
      estimatedCost: 0,
      estimatedTransportCost: 150,
      netRecoveryValue: Math.round(replacementCost * 0.4 * qty) - 150,
      co2AvoidedKg: Number((9.2 * qty).toFixed(1)),
      rationale: 'High social utility when item is functional or needs only minor upkeep.',
    },
    {
      pathway: 'EXCHANGE',
      label: 'Peer / Trade-In Exchange',
      feasible: isFunctional || isFair || isRepairable,
      score: isFunctional ? 72 : isFair ? 68 : 45,
      estimatedGrossValue: Math.round(replacementCost * 0.3 * qty),
      estimatedCost: 0,
      estimatedTransportCost: transportStd,
      netRecoveryValue: Math.round(replacementCost * 0.3 * qty) - transportStd,
      co2AvoidedKg: Number((7.4 * qty).toFixed(1)),
      rationale: 'Trade-in or neighbourhood swap offsets replacement cost.',
    },
    {
      pathway: 'REMANUFACTURE',
      label: 'Parts / Core Remanufacture',
      feasible: isRepairable || isSevere,
      score: isSevere ? 64 : isRepairable ? 60 : 30,
      estimatedGrossValue: Math.round(replacementCost * 0.25 * qty),
      estimatedCost: 500,
      estimatedTransportCost: transportHeavy,
      netRecoveryValue: Math.round(replacementCost * 0.25 * qty) - 500 - transportHeavy,
      co2AvoidedKg: Number((6.8 * qty).toFixed(1)),
      rationale: 'Salvages working sub-assemblies and motors/housings for industrial reuse.',
    },
    {
      pathway: 'RECYCLE',
      label: 'Authorised Material Recycling',
      feasible: !hasCriticalHazard || hazards.includes('E_WASTE'),
      score: isSevere ? 88 : hasCriticalHazard ? 78 : isRepairable ? 52 : 35,
      estimatedGrossValue: scrapGross,
      estimatedCost: 100,
      estimatedTransportCost: transportStd,
      netRecoveryValue: scrapGross - 100 - transportStd,
      co2AvoidedKg: Number((4.5 * qty).toFixed(1)),
      rationale: `Recovers raw materials (${analysis.primaryMaterials.join(', ')}) through certified recyclers.`,
    },
    {
      pathway: 'RESPONSIBLE_DISPOSAL',
      label: 'Authorised Hazardous Disposal',
      feasible: true,
      score: hasCriticalHazard && isSevere ? 94 : hasCriticalHazard ? 84 : 18,
      estimatedGrossValue: 0,
      estimatedCost: 250,
      estimatedTransportCost: transportStd,
      netRecoveryValue: -450,
      co2AvoidedKg: Number((2.0 * qty).toFixed(1)),
      rationale: hasCriticalHazard
        ? `Mandatory safe routing for ${hazards.join(', ')} to prevent fire/contamination risk.`
        : 'Last-resort compliant disposal when recovery is not feasible.',
      safetyWarning: hasCriticalHazard
        ? 'Route only to an authorised hazardous/e-waste facility.'
        : undefined,
    },
  ];

  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const top = sorted[0];

  let verdict: DecisionRanking['repairVsReplaceVerdict'] = 'REPAIR_RECOMMENDED';
  if (hasCriticalHazard && isSevere) {
    verdict = 'HAZARD_DISPOSAL';
  } else if (top.pathway === 'REUSE' || top.pathway === 'RESELL' || top.pathway === 'DONATE') {
    verdict = 'REUSE_DIRECTLY';
  } else if (top.pathway === 'RECYCLE' || top.pathway === 'RESPONSIBLE_DISPOSAL') {
    verdict = 'REPLACE_OR_RECYCLE';
  }

  return {
    recommendedPathway: top.pathway as CircularPathway,
    repairVsReplaceVerdict: verdict,
    estimatedReplacementCost: replacementCost * qty,
    pathways: sorted,
    explanation: `${top.label} ranked #1 (score ${top.score}/100): ${top.rationale}`,
    uncertaintyNote:
      analysis.overallConfidence < 0.75
        ? 'Estimates carry moderate uncertainty until clarifying questions and physical inspection are confirmed.'
        : 'Estimates are based on visible condition and category benchmarks; local quotes may vary.',
    generatedAt: new Date().toISOString(),
  };
}
