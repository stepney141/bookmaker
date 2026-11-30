import { useEffect, useState } from "react";
import { Link } from "react-router";

import { deleteLearningPath } from "../api/delete-learning-path";
import { fetchLearningPaths } from "../api/fetch-learning-paths";
import { formatLearningPathCreatedAt } from "../utils/format-learning-path-created-at";
import {
  isLearningPathNotFound,
  learningPathDeleteErrorMessage,
  learningPathHistoryLoadErrorMessage
} from "../utils/learning-path-error-message";

import type { LearningPathSummary } from "@/types/api";
import type { JSX } from "react";

type HistoryState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "loaded"; readonly paths: readonly LearningPathSummary[] };

export function LearningPathHistory(): JSX.Element {
  const [history, setHistory] = useState<HistoryState>({ status: "loading" });
  const [deletingIds, setDeletingIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    void fetchLearningPaths()
      .then((paths) => {
        if (!ignore) {
          setHistory({ status: "loaded", paths });
        }
      })
      .catch(() => {
        if (!ignore) {
          setHistory({ status: "error" });
        }
      });

    return () => {
      ignore = true;
    };
  }, []);

  function removeFromHistory(id: string): void {
    setHistory((previous) =>
      previous.status === "loaded"
        ? { status: "loaded", paths: previous.paths.filter((path) => path.id !== id) }
        : previous
    );
  }

  async function remove({ id, topic }: LearningPathSummary): Promise<void> {
    if (!window.confirm(`「${topic}」の学習ルートを削除しますか？`)) {
      return;
    }

    setDeleteError(null);
    setDeletingIds((previous) => new Set(previous).add(id));
    try {
      await deleteLearningPath(id);
      removeFromHistory(id);
    } catch (cause) {
      if (isLearningPathNotFound(cause)) {
        removeFromHistory(id);
      }
      setDeleteError(learningPathDeleteErrorMessage(cause));
    } finally {
      setDeletingIds((previous) => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <section className="view" aria-labelledby="learning-path-history-heading">
      <h2 id="learning-path-history-heading" className="section-label">
        過去の学習ルート
      </h2>
      {history.status === "loading" ? (
        <p className="status" role="status">
          過去の学習ルートを読み込んでいます。
        </p>
      ) : null}
      {history.status === "error" ? (
        <p className="status status--error" role="alert">
          {learningPathHistoryLoadErrorMessage}
        </p>
      ) : null}
      {deleteError !== null ? (
        <p className="status status--error" role="alert">
          {deleteError}
        </p>
      ) : null}
      {history.status === "loaded" && history.paths.length === 0 ? (
        <p className="status" role="status">
          保存された学習ルートはありません。
        </p>
      ) : null}
      {history.status === "loaded" && history.paths.length > 0 ? (
        <ul className="result-list learning-path-history">
          {history.paths.map((path) => {
            const { id, topic, createdAt, planner } = path;
            const deleting = deletingIds.has(id);
            return (
              <li key={id} className="learning-path-history__item">
                <div className="view-heading">
                  <div>
                    <h3>{deleting ? topic : <Link to={`/learning-path/${encodeURIComponent(id)}`}>{topic}</Link>}</h3>
                    <p>
                      作成日時：<time dateTime={createdAt}>{formatLearningPathCreatedAt(createdAt)}</time>
                    </p>
                    <p>生成元：{planner.label}</p>
                  </div>
                  <div className="toolbar">
                    <button
                      type="button"
                      disabled={deleting}
                      aria-label={`「${topic}」の学習ルートを削除`}
                      onClick={() => void remove(path)}
                    >
                      削除
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
