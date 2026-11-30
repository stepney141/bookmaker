import { requestJson } from "@/lib/api-client";

import type { LearningPathSummary } from "@/types/api";

export function fetchLearningPaths(): Promise<readonly LearningPathSummary[]> {
  return requestJson<readonly LearningPathSummary[]>("/api/learning-paths");
}
