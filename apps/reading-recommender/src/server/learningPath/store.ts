import { randomUUID } from "node:crypto";

import type { LearningPathContent } from "./types";
import type { LearningPath, LearningPathSummary } from "../../types/api";
import type Database from "better-sqlite3";

type LearningPathRow = {
  readonly created_at: string;
  readonly learning_path_json: string;
};

export function saveLearningPath(db: Database.Database, content: LearningPathContent): LearningPath {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare("INSERT INTO learning_path (id, created_at, learning_path_json) VALUES (?, ?, ?)").run(
    id,
    createdAt,
    JSON.stringify(content)
  );
  return { ...content, id, createdAt };
}

export function findLearningPath(db: Database.Database, id: string): LearningPath | null {
  const row = db.prepare("SELECT created_at, learning_path_json FROM learning_path WHERE id = ?").get(id) as
    | LearningPathRow
    | undefined;
  if (!row) {
    return null;
  }

  const content = JSON.parse(row.learning_path_json) as LearningPathContent;
  // Routes saved before the digital collection fields were introduced lack both keys.
  const stages: LearningPath["stages"] = content.stages.map((stage) => ({
    ...stage,
    books: stage.books.map((book) =>
      !Object.hasOwn(book, "ndlDigitalAccess") && !Object.hasOwn(book, "ndlDigitalUrl")
        ? { ...book, ndlDigitalAccess: "unknown", ndlDigitalUrl: "" }
        : book
    )
  }));

  return { ...content, stages, id, createdAt: row.created_at };
}

export function listLearningPaths(db: Database.Database): readonly LearningPathSummary[] {
  const rows = db
    .prepare("SELECT id, created_at, learning_path_json FROM learning_path ORDER BY created_at DESC, rowid DESC")
    .all() as readonly (LearningPathRow & { readonly id: string })[];

  return rows.map(({ id, created_at, learning_path_json }) => {
    const { topic, planner } = JSON.parse(learning_path_json) as LearningPathContent;
    return { id, topic, createdAt: created_at, planner };
  });
}

export function deleteLearningPath(db: Database.Database, id: string): boolean {
  return db.prepare("DELETE FROM learning_path WHERE id = ?").run(id).changes > 0;
}
