import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { createLearningPath } from "../api/create-learning-path";
import { fetchLearningPathPlanners } from "../api/fetch-learning-path-planners";
import { learningPathErrorMessage } from "../utils/learning-path-error-message";

import type { LearningPathPlannerId, LearningPathPlannerInfo } from "@/types/api";
import type { JSX } from "react";

export function LearningPathView(): JSX.Element {
  const navigate = useNavigate();
  const mounted = useRef(false);
  const [topic, setTopic] = useState("");
  const [planners, setPlanners] = useState<readonly LearningPathPlannerInfo[] | null>(null);
  const [plannerId, setPlannerId] = useState<LearningPathPlannerId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    void fetchLearningPathPlanners()
      .then((nextPlanners) => {
        setPlanners(nextPlanners);
        setPlannerId(nextPlanners.length > 0 ? nextPlanners[0].id : null);
      })
      .catch(() => {
        setError("生成元の読み込みに失敗しました。再読み込みしてください。");
      });
  }, []);

  async function submit(): Promise<void> {
    if (pending || plannerId === null) {
      return;
    }
    const trimmedTopic = topic.trim();
    if (trimmedTopic.length < 1 || trimmedTopic.length > 200) {
      setError("学びたいテーマを1〜200文字で入力してください。");
      return;
    }

    setError(null);
    setPending(true);
    try {
      const { id } = await createLearningPath(trimmedTopic, plannerId);
      if (mounted.current) {
        void navigate(`/learning-path/${id}`);
      }
    } catch (cause) {
      if (mounted.current) {
        setError(learningPathErrorMessage(cause));
      }
    } finally {
      if (mounted.current) {
        setPending(false);
      }
    }
  }

  const formDisabled = pending || plannerId === null;

  return (
    <section className="view" aria-busy={pending}>
      <h2>学習ルート</h2>
      <p className="status">読みたい本と積読本から、学びたいテーマに沿った読む順番を作成します。</p>
      {planners === null && error === null ? <p className="status">生成元を読み込んでいます。</p> : null}
      {planners?.length === 0 ? (
        <p className="status">
          生成元が設定されていません。Claude を使う場合は ANTHROPIC_API_KEY、OpenAI を使う場合は OPENAI_API_KEY と
          OPENAI_LEARNING_PATH_MODEL を設定して、サーバーを再起動してください。
        </p>
      ) : null}
      <form
        className="view compact"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          学びたいテーマ
          <input
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            placeholder="測度論的確率論を勉強したい"
            maxLength={200}
            required
            disabled={formDisabled}
          />
        </label>
        {planners !== null && planners.length >= 2 && plannerId !== null ? (
          <label>
            生成元
            <select
              value={plannerId}
              onChange={(event) => setPlannerId(event.target.value as LearningPathPlannerId)}
              disabled={formDisabled}
            >
              {planners.map((planner) => (
                <option key={planner.id} value={planner.id}>
                  {planner.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="toolbar">
          <button type="submit" disabled={formDisabled}>
            学習ルートを作成
          </button>
        </div>
      </form>
      {pending ? (
        <p className="status" role="status">
          学習ルートを作成しています。数十秒かかることがあります。
        </p>
      ) : null}
      {error ? (
        <p className="status status--error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
