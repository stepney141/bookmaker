import { expect, it } from "vitest";

import { openTestAppDb } from "../testing/appDb";
import { wishBook } from "../testing/books";

import { findLearningPath } from "./store";

it.each([
  { name: "both keys missing", stored: {}, expected: { ndlDigitalAccess: "unknown", ndlDigitalUrl: "" } },
  {
    name: "a confirmed digital copy",
    stored: { ndlDigitalAccess: "soshin", ndlDigitalUrl: "https://dl.ndl.go.jp/pid/1" },
    expected: { ndlDigitalAccess: "soshin", ndlDigitalUrl: "https://dl.ndl.go.jp/pid/1" }
  },
  { name: "only the access key", stored: { ndlDigitalAccess: "none" }, expected: { ndlDigitalAccess: "none" } },
  {
    name: "only the URL key",
    stored: { ndlDigitalUrl: "https://dl.ndl.go.jp/pid/1" },
    expected: { ndlDigitalUrl: "https://dl.ndl.go.jp/pid/1" }
  },
  {
    name: "invalid values",
    stored: { ndlDigitalAccess: "restricted", ndlDigitalUrl: null },
    expected: { ndlDigitalAccess: "restricted", ndlDigitalUrl: null }
  }
])("reads a saved book with $name", ({ stored, expected }) => {
  const appDb = openTestAppDb();
  const id = "saved-path";
  const createdAt = "2024-01-01T00:00:00.000Z";
  const {
    ndlDigitalAccess: _access,
    ndlDigitalUrl: _url,
    ...sourceBook
  } = wishBook({
    bookmeterUrl: "https://bookmeter.example/books/1",
    title: "入門書",
    remoteRank: 1
  });
  const book = { ...sourceBook, reason: "基礎を扱うため" };
  const stage = { title: "入門", goal: "基礎を理解する" };
  const content = {
    topic: "数学",
    overview: "基礎から学びます。",
    stages: [{ ...stage, books: [{ ...book, ...stored }] }],
    gaps: [],
    planner: { id: "anthropic", label: "Claude", modelId: "response-model" }
  };
  appDb.db
    .prepare("INSERT INTO learning_path (id, created_at, learning_path_json) VALUES (?, ?, ?)")
    .run(id, createdAt, JSON.stringify(content));

  expect(findLearningPath(appDb.db, id)).toStrictEqual({
    ...content,
    stages: [{ ...stage, books: [{ ...book, ...expected }] }],
    id,
    createdAt
  });
});
