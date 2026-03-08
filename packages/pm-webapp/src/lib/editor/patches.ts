import type { ChronicleContent, DocumentPatch, PrdContent } from '@/lib/types';

export function applyPatch(
  patch: DocumentPatch,
  currentRevision: number,
  contentJson: Record<string, string>,
): { applied: true; newContent: Record<string, string> } | { applied: false } {
  if (patch.base_revision !== currentRevision) {
    return { applied: false };
  }

  const key = `${patch.section}.${patch.field}`;
  const parts = key.split('.');
  const fieldKey = parts[parts.length - 1];

  return {
    applied: true,
    newContent: { ...contentJson, [fieldKey]: patch.value },
  };
}

export function buildContentFromPatches(
  patches: DocumentPatch[],
  contentJson: Record<string, string>,
): Record<string, string> {
  const sorted = [...patches].sort((a, b) => a.seq - b.seq);
  let result = { ...contentJson };
  for (const patch of sorted) {
    const parts = `${patch.section}.${patch.field}`.split('.');
    const fieldKey = parts[parts.length - 1];
    result = { ...result, [fieldKey]: patch.value };
  }
  return result;
}

export const CHRONICLE_SECTIONS: { key: keyof ChronicleContent; label: string }[] = [
  { key: 'persona', label: 'Persona' },
  { key: 'before', label: 'Before State' },
  { key: 'entryPoint', label: 'Entry Point' },
  { key: 'journey', label: 'Journey' },
  { key: 'emotionalMoments', label: 'Emotional Moments' },
  { key: 'success', label: 'Success State' },
  { key: 'failureModes', label: 'Failure Modes' },
  { key: 'featuresTouched', label: 'Features Touched' },
  { key: 'openQuestions', label: 'Open Questions' },
  { key: 'futureVersions', label: 'Future Versions' },
];

export const PRD_SECTIONS: { key: keyof PrdContent; label: string }[] = [
  { key: 'whatIsThis', label: 'What Is This' },
  { key: 'contextAndIncentive', label: 'Context & Incentive' },
  { key: 'goals', label: 'Goals' },
  { key: 'nonGoals', label: 'Non-Goals' },
  { key: 'chronicleReference', label: 'Chronicle Reference' },
  { key: 'userFlow', label: 'User Flow' },
  { key: 'featureDetails', label: 'Feature Details' },
  { key: 'edgeCases', label: 'Edge Cases' },
  { key: 'risksAndMitigation', label: 'Risks & Mitigation' },
  { key: 'scopingAndTimeline', label: 'Scoping & Timeline' },
  { key: 'conceptMocks', label: 'Concept Mocks' },
  { key: 'research', label: 'Research' },
  { key: 'tbdAndFuture', label: 'TBD & Future' },
];

export const CHRONICLE_CHECKLIST_ITEMS = [
  { item: 'persona', label: 'Persona defined' },
  { item: 'before', label: 'Before state described' },
  { item: 'entryPoint', label: 'Entry point specified' },
  { item: 'journey', label: 'Journey documented (min. 4 steps)' },
  { item: 'success', label: 'Success state defined' },
  { item: 'failureModes', label: 'Failure modes identified' },
] as const;

export const PRD_CHECKLIST_ITEMS = [
  { item: 'linkedAndApprovedChronicle', label: 'Linked & approved Chronicle' },
  { item: 'measurableGoals', label: 'Measurable goals stated' },
  { item: 'nonGoalsExplicit', label: 'Non-goals explicit' },
  { item: 'userFlowComplete', label: 'User flow complete' },
  { item: 'top3EdgeCases', label: 'Top 3 edge cases covered' },
  { item: 'noBlankRequiredSections', label: 'No blank required sections' },
] as const;
