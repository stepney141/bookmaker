const createdAtFormatter = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeStyle: "short" });

export function formatLearningPathCreatedAt(createdAt: string): string {
  return createdAtFormatter.format(new Date(createdAt));
}
