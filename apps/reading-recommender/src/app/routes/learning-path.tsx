import { LearningPathHistory } from "@/features/learning-path/components/learning-path-history";
import { LearningPathView } from "@/features/learning-path/components/learning-path-view";

import type { JSX } from "react";

export function LearningPathRoute(): JSX.Element {
  return (
    <div className="view">
      <LearningPathView />
      <LearningPathHistory />
    </div>
  );
}
