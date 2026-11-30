import { useEffect, useState } from "react";
import { Link } from "react-router";

import { fetchLearningPath } from "../api/fetch-learning-path";
import { learningPathLoadErrorMessage } from "../utils/learning-path-error-message";

import { LearningPathResult } from "./learning-path-result";

import type { LearningPath } from "@/types/api";
import type { JSX } from "react";

type Props = {
  readonly id: string;
};

type DetailState =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly learningPath: LearningPath }
  | { readonly status: "error"; readonly message: string };

export function LearningPathDetailView({ id }: Props): JSX.Element {
  const [detail, setDetail] = useState<DetailState>({ status: "loading" });

  useEffect(() => {
    let ignore = false;
    void fetchLearningPath(id)
      .then((learningPath) => {
        if (!ignore) {
          setDetail({ status: "loaded", learningPath });
        }
      })
      .catch((cause) => {
        if (!ignore) {
          setDetail({ status: "error", message: learningPathLoadErrorMessage(cause) });
        }
      });

    return () => {
      ignore = true;
    };
  }, [id]);

  return (
    <section className="view">
      <div className="toolbar">
        <Link to="/learning-path">学習ルートの作成・一覧へ</Link>
      </div>
      {detail.status === "loading" ? (
        <p className="status" role="status">
          学習ルートを読み込んでいます。
        </p>
      ) : null}
      {detail.status === "error" ? (
        <p className="status status--error" role="alert">
          {detail.message}
        </p>
      ) : null}
      {detail.status === "loaded" ? <LearningPathResult learningPath={detail.learningPath} /> : null}
    </section>
  );
}
