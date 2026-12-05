export const PIPELINE_STEPS = [
  "finalize",
  "hash",
  "probe",
  "transcribe",
  "signals",
  "summarize",
  "notify",
] as const;

export type PipelineStep = (typeof PIPELINE_STEPS)[number];

export function nextPipelineStep(done: readonly PipelineStep[]): PipelineStep | null {
  return PIPELINE_STEPS.find((step) => !done.includes(step)) ?? null;
}

export type TranscriptSegment = { speaker: string; text: string; startSec: number };

/** Two speakers and a majority of words from neither side alone. */
export function transcriptSignals(segments: TranscriptSegment[]): { twoSpeakers: boolean; speechShare: number } {
  const speakers = new Set(segments.map((s) => s.speaker).filter(Boolean));
  const words = segments.reduce((sum, s) => sum + s.text.split(/\s+/).filter(Boolean).length, 0);
  const bySpeaker = new Map<string, number>();
  for (const segment of segments) {
    const n = segment.text.split(/\s+/).filter(Boolean).length;
    bySpeaker.set(segment.speaker, (bySpeaker.get(segment.speaker) ?? 0) + n);
  }
  const top = Math.max(0, ...bySpeaker.values());
  const share = words === 0 ? 0 : 1 - top / words;
  return { twoSpeakers: speakers.size >= 2, speechShare: share };
}
