import type {
  DecisionRanking,
  MatchedStakeholder,
  MultimodalAnalysis,
  ResearchReport,
} from '@circularos/shared';
import { evaluateCircularPathways } from './decisionEngine.js';
import { runResearchAndDiagnostics } from './researchAgent.js';
import { matchLocalStakeholders } from './stakeholderMatcher.js';

export interface AgentStepRecord {
  stepName: string;
  agentName: string;
  status: 'SUCCEEDED' | 'SKIPPED' | 'FAILED';
  inputJson: Record<string, unknown>;
  outputJson: Record<string, unknown>;
  citationsJson?: unknown;
  durationMs: number;
}

export interface OrchestratedPipelineResult {
  decisionRanking: DecisionRanking;
  researchReport: ResearchReport | null;
  matchedStakeholders: MatchedStakeholder[];
  safetyAssessment: {
    hazards: string[];
    requiresAuthorisedFacility: boolean;
    diyRepairAllowed: boolean;
    advisory: string;
  };
  proposedActions: Array<{
    actionType: 'SCHEDULE_REPAIR' | 'CREATE_LISTING' | 'SCHEDULE_COLLECTION' | 'DONATE';
    label: string;
    description: string;
    requiresApproval: true;
  }>;
  agentSteps: AgentStepRecord[];
}

export async function runMultiAgentPipeline(
  analysis: MultimodalAnalysis,
  itemTitle = 'Scanned Resource',
  existingResearchReport?: ResearchReport | null
): Promise<OrchestratedPipelineResult> {
  const agentSteps: AgentStepRecord[] = [];

  // 1. Safety & Diagnostic Agent (Deterministic Policy Guard)
  const safetyStart = Date.now();
  const hazards = analysis.hazardFlags.filter((h) => h !== 'NONE');
  const requiresAuthorisedFacility =
    hazards.includes('LITHIUM_BATTERY') ||
    hazards.includes('CHEMICAL') ||
    hazards.includes('E_WASTE') ||
    hazards.includes('PRESSURIZED');
  const diyRepairAllowed =
    !hazards.includes('LITHIUM_BATTERY') &&
    !hazards.includes('CHEMICAL') &&
    !hazards.includes('PRESSURIZED');

  const safetyAssessment = {
    hazards: hazards.length > 0 ? hazards : ['NONE'],
    requiresAuthorisedFacility,
    diyRepairAllowed,
    advisory:
      analysis.safetyNotice ??
      (requiresAuthorisedFacility
        ? `Regulated materials detected (${hazards.join(', ')}). Use certified handling.`
        : 'No critical hazards detected from visible inspection.'),
  };

  agentSteps.push({
    stepName: 'SAFETY_DIAGNOSTIC_AGENT',
    agentName: 'Safety & Diagnostic Agent',
    status: 'SUCCEEDED',
    inputJson: { conditionGrade: analysis.conditionGrade, hazardFlags: analysis.hazardFlags },
    outputJson: safetyAssessment,
    durationMs: Math.max(1, Date.now() - safetyStart),
  });

  // 2. Research, Repair Diagnostics & Market Intelligence Agent
  let researchReport: ResearchReport | null = existingResearchReport ?? null;
  const researchStart = Date.now();
  if (researchReport) {
    agentSteps.push({
      stepName: 'RESEARCH_MARKET_AGENT',
      agentName: 'Research & Market Agent',
      status: 'SUCCEEDED',
      inputJson: { itemTitle, reused: true },
      outputJson: {
        provider: researchReport.provider,
        groundingUsed: researchReport.groundingUsed,
        citationCount: researchReport.citations.length,
        repairComplexity: researchReport.repairDiagnostics.repairComplexity,
        demandLevel: researchReport.marketIntelligence.demandLevel,
      },
      citationsJson: researchReport.citations,
      durationMs: 1,
    });
  } else {
    try {
      const res = await runResearchAndDiagnostics(analysis, itemTitle);
      researchReport = res.report;
      agentSteps.push({
        stepName: 'RESEARCH_MARKET_AGENT',
        agentName: 'Research & Market Agent',
        status: 'SUCCEEDED',
        inputJson: { itemTitle, category: analysis.objects[0]?.category ?? 'General' },
        outputJson: {
          provider: res.report.provider,
          groundingUsed: res.report.groundingUsed,
          citationCount: res.report.citations.length,
          repairComplexity: res.report.repairDiagnostics.repairComplexity,
          demandLevel: res.report.marketIntelligence.demandLevel,
        },
        citationsJson: res.report.citations,
        durationMs: res.durationMs,
      });
    } catch (err) {
      agentSteps.push({
        stepName: 'RESEARCH_MARKET_AGENT',
        agentName: 'Research & Market Agent',
        status: 'FAILED',
        inputJson: { itemTitle },
        outputJson: { error: (err as Error).message },
        durationMs: Math.max(1, Date.now() - researchStart),
      });
    }
  }

  // 3. Circular Decision Agent (Deterministic 9-Pathway Scoring)
  const decisionStart = Date.now();
  const decisionRanking = evaluateCircularPathways(analysis);

  agentSteps.push({
    stepName: 'CIRCULAR_DECISION_AGENT',
    agentName: 'Circular Decision Agent',
    status: 'SUCCEEDED',
    inputJson: {
      conditionGrade: analysis.conditionGrade,
      materials: analysis.primaryMaterials,
      confidence: analysis.overallConfidence,
    },
    outputJson: {
      recommendedPathway: decisionRanking.recommendedPathway,
      verdict: decisionRanking.repairVsReplaceVerdict,
      topScore: decisionRanking.pathways[0]?.score ?? 0,
    },
    durationMs: Math.max(1, Date.now() - decisionStart),
  });

  // 4. Stakeholder Matching Agent (Deterministic Local Discovery)
  const matchStart = Date.now();
  const matchedStakeholders = await matchLocalStakeholders({
    analysis,
    recommendedPathway: decisionRanking.recommendedPathway,
  });

  agentSteps.push({
    stepName: 'STAKEHOLDER_MATCHING_AGENT',
    agentName: 'Stakeholder Matching Agent',
    status: 'SUCCEEDED',
    inputJson: { recommendedPathway: decisionRanking.recommendedPathway },
    outputJson: {
      matchCount: matchedStakeholders.length,
      topMatch: matchedStakeholders[0]?.orgName ?? null,
    },
    durationMs: Math.max(1, Date.now() - matchStart),
  });

  // 5. Action & Logistics Proposal Agent (Approval-gated)
  const actionStart = Date.now();
  const top = decisionRanking.recommendedPathway;
  const proposedActions: OrchestratedPipelineResult['proposedActions'] = [];

  if (top === 'REPAIR' || top === 'REFURBISH') {
    proposedActions.push({
      actionType: 'SCHEDULE_REPAIR',
      label: 'Find & Request Local Repair Quote',
      description: 'Draft a repair request for qualified local technicians (requires your approval).',
      requiresApproval: true,
    });
  }
  if (top === 'RESELL' || top === 'REUSE' || top === 'EXCHANGE') {
    proposedActions.push({
      actionType: 'CREATE_LISTING',
      label: 'Draft Circular Marketplace Listing',
      description: 'Prepare a local resale/exchange listing with suggested reserve value.',
      requiresApproval: true,
    });
  }
  if (top === 'DONATE') {
    proposedActions.push({
      actionType: 'DONATE',
      label: 'Match with Local NGO / Community',
      description: 'Prepare a donation handoff request for verified community organisations.',
      requiresApproval: true,
    });
  }
  proposedActions.push({
    actionType: 'SCHEDULE_COLLECTION',
    label:
      top === 'RESPONSIBLE_DISPOSAL' || top === 'RECYCLE'
        ? 'Schedule Authorised Recycler Pickup'
        : 'Schedule Fallback Recycler Collection',
    description: 'Arrange pickup with a verified collector/recycler and generate a Material Passport.',
    requiresApproval: true,
  });

  agentSteps.push({
    stepName: 'ACTION_ORCHESTRATION_AGENT',
    agentName: 'Action & Logistics Agent',
    status: 'SUCCEEDED',
    inputJson: { recommendedPathway: top },
    outputJson: { proposedActionCount: proposedActions.length },
    durationMs: Math.max(1, Date.now() - actionStart),
  });

  return {
    decisionRanking,
    researchReport,
    matchedStakeholders,
    safetyAssessment,
    proposedActions,
    agentSteps,
  };
}
