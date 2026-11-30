import { ApiRequestError } from "@/lib/api-client";

export function learningPathErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    switch (error.code) {
      case "invalid_request":
        return "学びたいテーマを1〜200文字で入力し、生成元を選んでください。";
      case "planner_unavailable":
        return "選択した生成元を利用できません。設定を確認して再読み込みしてください。";
      case "no_candidates":
        return "リストに該当する本がありません。テーマを変えてお試しください。";
      case "planner_failed":
        return "生成元が学習ルートを作成できませんでした。少し時間をおいて再度お試しください。";
    }
  }
  return "学習ルートの作成に失敗しました。少し時間をおいて再度お試しください。";
}

export function isLearningPathNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "learning_path_not_found";
}

export function learningPathLoadErrorMessage(error: unknown): string {
  if (isLearningPathNotFound(error)) {
    return "指定した学習ルートは見つかりません。";
  }
  return "学習ルートの読み込みに失敗しました。再読み込みしてください。";
}

export const learningPathHistoryLoadErrorMessage = "過去の学習ルートの読み込みに失敗しました。再読み込みしてください。";

export function learningPathDeleteErrorMessage(error: unknown): string {
  if (isLearningPathNotFound(error)) {
    return "指定した学習ルートは既に削除されています。";
  }
  return "学習ルートの削除に失敗しました。少し時間をおいて再度お試しください。";
}
