import { useParams } from "react-router";

import { LearningPathDetailView } from "@/features/learning-path/components/learning-path-detail-view";

import type { JSX } from "react";

export function LearningPathDetailRoute(): JSX.Element {
  const { learningPathId } = useParams<"learningPathId">();
  if (learningPathId === undefined) {
    throw new Error("Learning path detail route requires learningPathId");
  }

  return <LearningPathDetailView key={learningPathId} id={learningPathId} />;
}
