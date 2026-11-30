import { requestJson } from "@/lib/api-client";

import type { LearningPath } from "@/types/api";

export function fetchLearningPath(id: string): Promise<LearningPath> {
  return requestJson<LearningPath>(`/api/learning-paths/${encodeURIComponent(id)}`);
}
