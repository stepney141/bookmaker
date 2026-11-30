import { requestNoContent } from "@/lib/api-client";

export function deleteLearningPath(id: string): Promise<void> {
  return requestNoContent(`/api/learning-paths/${encodeURIComponent(id)}`, { method: "DELETE" });
}
