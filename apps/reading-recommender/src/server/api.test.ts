import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createApiServer } from "./api";
import { createReadingRecommenderService } from "./service";
import { openTestAppDb } from "./testing/appDb";
import { wishBook } from "./testing/books";
import { createSourceDb } from "./testing/sourceDb";

import type { EmbeddingProvider } from "./embedding/types";
import type { LearningPathPlanner } from "./learningPath/types";
import type { SourceBookLists } from "./testing/sourceDb";
import type { CurrentRecommendation, LearningPath, LearningPathPlannerInfo, SearchResult } from "../types/api";
import type { FastifyInstance } from "fastify";

async function createTestApi(
  input: {
    readonly books: SourceBookLists;
    readonly planners?: readonly LearningPathPlanner[];
    readonly embeddingProvider?: EmbeddingProvider;
  },
  appDb = openTestAppDb()
): Promise<FastifyInstance> {
  const directory = mkdtempSync(join(tmpdir(), "reading-api-test-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const booksDbPath = join(directory, "books.sqlite");
  createSourceDb(booksDbPath, input.books);
  const service = createReadingRecommenderService({
    appDb,
    booksDbPath,
    learningPathPlanners: input.planners,
    embeddingProvider: input.embeddingProvider
  });
  const app = await createApiServer(service);
  onTestFinished(() => app.close());
  return app;
}

const studyBookRow = {
  bookmeter_url: "https://bookmeter.com/books/category-theory",
  book_title: "圏論入門",
  author: "著者",
  publisher: "出版社",
  published_date: "2025",
  description: "圏と関手を解説します。",
  exist_in_utokyo: "Yes",
  utokyo_opac: "https://example.com/opac/category-theory"
};

const studyBooks: SourceBookLists = { wish: [studyBookRow], stacked: [] };

const anthropicInfo: LearningPathPlannerInfo = {
  id: "anthropic",
  label: "Claude",
  modelId: "configured-anthropic-model"
};
const openaiInfo: LearningPathPlannerInfo = {
  id: "openai",
  label: "OpenAI",
  modelId: "configured-openai-model"
};

function createPlanner(info: LearningPathPlannerInfo): LearningPathPlanner {
  return {
    ...info,
    plan: ({ candidates }) =>
      Promise.resolve({
        modelId: "actual-response-model",
        output: {
          overview: "入門書から定義を学びます。",
          stages: [
            {
              title: "入門",
              goal: "関手を理解する",
              books: candidates.map(({ id }) => ({ id, reason: "基礎概念を順に学べます。" }))
            }
          ],
          gaps: ["発展的な内容を扱う本がありません。"]
        }
      })
  };
}

const recommendationBooks: SourceBookLists = {
  stacked: [
    { bookmeter_url: "https://bookmeter.com/books/algebra", book_title: "代数学" },
    { bookmeter_url: "https://bookmeter.com/books/history", book_title: "日本史" },
    { bookmeter_url: "https://bookmeter.com/books/language", book_title: "言語学" }
  ],
  wish: [{ bookmeter_url: "https://bookmeter.com/books/random-candidate", book_title: "科学の歴史" }]
};

const searchBooks: SourceBookLists = {
  wish: [
    {
      bookmeter_url: "https://bookmeter.com/books/wish-utokyo",
      book_title: "暗号理論",
      exist_in_utokyo: "Yes",
      ndl_digital_access: "internet"
    },
    {
      bookmeter_url: "https://bookmeter.com/books/wish-other",
      book_title: "暗号技術",
      exist_in_utokyo: "No",
      ndl_digital_access: "soshin"
    }
  ],
  stacked: [
    {
      bookmeter_url: "https://bookmeter.com/books/stacked-other",
      book_title: "暗号入門",
      exist_in_utokyo: "No",
      ndl_digital_access: "kannai"
    },
    { bookmeter_url: "https://bookmeter.com/books/stacked-utokyo", book_title: "暗号実践", exist_in_utokyo: "Yes" }
  ]
};

const twelveMatchingBooks: SourceBookLists = {
  wish: Array.from({ length: 12 }, (_, index) => ({
    bookmeter_url: `https://bookmeter.com/books/cryptography-${index + 1}`,
    book_title: `暗号資料 ${index + 1}`
  })),
  stacked: []
};

describe("search API", () => {
  it("uses the configured search result count when limit is omitted", async () => {
    const app = await createTestApi({ books: twelveMatchingBooks });

    const response = await app.inject({ method: "GET", url: "/api/search?q=暗号" });

    expect(response.statusCode).toBe(200);
    const results = response.json<readonly SearchResult[]>();
    expect(results).toHaveLength(10);
    expect(new Set(results.map((book) => book.bookmeterUrl)).size).toBe(10);
    expect(twelveMatchingBooks.wish.map((book) => book.bookmeter_url)).toEqual(
      expect.arrayContaining(results.map((book) => book.bookmeterUrl))
    );
  });

  it("returns all 12 matching books with limit 100", async () => {
    const app = await createTestApi({ books: twelveMatchingBooks });

    const response = await app.inject({ method: "GET", url: "/api/search?q=暗号&limit=100" });

    expect(response.statusCode).toBe(200);
    const results = response.json<readonly SearchResult[]>();
    expect(results).toHaveLength(12);
    expect(new Set(results.map((book) => book.bookmeterUrl))).toEqual(
      new Set(twelveMatchingBooks.wish.map((book) => book.bookmeter_url))
    );
  });

  it.each(["101", "0", "1.5", "abc"])("rejects invalid search limit %s", async (limit) => {
    const app = await createTestApi({ books: twelveMatchingBooks });

    const response = await app.inject({ method: "GET", url: `/api/search?q=暗号&limit=${limit}` });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid_request" });
  });

  it.each([
    {
      query: "list=stacked",
      urls: ["https://bookmeter.com/books/stacked-other", "https://bookmeter.com/books/stacked-utokyo"]
    },
    {
      query: "library=utokyo",
      urls: ["https://bookmeter.com/books/wish-utokyo", "https://bookmeter.com/books/stacked-utokyo"]
    },
    {
      query: "digital=home",
      urls: ["https://bookmeter.com/books/wish-utokyo", "https://bookmeter.com/books/wish-other"]
    },
    {
      query: "digital=home,onsite",
      urls: [
        "https://bookmeter.com/books/wish-utokyo",
        "https://bookmeter.com/books/wish-other",
        "https://bookmeter.com/books/stacked-other"
      ]
    },
    {
      query: "digital=home&digital=onsite,home",
      urls: [
        "https://bookmeter.com/books/wish-utokyo",
        "https://bookmeter.com/books/wish-other",
        "https://bookmeter.com/books/stacked-other"
      ]
    }
  ])("returns only books matching $query", async ({ query, urls }) => {
    const app = await createTestApi({ books: searchBooks });

    const response = await app.inject({ method: "GET", url: `/api/search?q=暗号&${query}` });

    expect(response.statusCode).toBe(200);
    const results = response.json<readonly SearchResult[]>();
    expect(results).toHaveLength(urls.length);
    expect(new Set(results.map((book) => book.bookmeterUrl))).toEqual(new Set(urls));
  });

  it.each(["digital=home", "digital=home&q=%EF%BC%81"])(
    "lists matching books without embeddings when no search terms are present in %s",
    async (query) => {
      const embed = vi.fn<EmbeddingProvider["embed"]>().mockResolvedValue([]);
      const app = await createTestApi({
        books: searchBooks,
        embeddingProvider: { providerId: "test", modelId: "test", dimension: 1, embed }
      });

      const response = await app.inject({ method: "GET", url: `/api/search?${query}` });

      expect(response.statusCode).toBe(200);
      const results = response.json<readonly SearchResult[]>();
      expect(results.map((book) => book.bookmeterUrl)).toEqual([
        "https://bookmeter.com/books/wish-utokyo",
        "https://bookmeter.com/books/wish-other"
      ]);
      expect(embed).not.toHaveBeenCalled();
    }
  );

  it.each([
    "list=bogus",
    "library=invalid",
    "digital=bogus",
    "list=wish,bogus",
    "library=utokyo,invalid",
    "digital=home,bogus"
  ])("rejects unknown filter values in %s", async (query) => {
    const app = await createTestApi({ books: searchBooks });

    const response = await app.inject({ method: "GET", url: `/api/search?q=暗号&${query}` });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid_request" });
  });
});

describe("recommendation API", () => {
  it("returns the only eligible random candidate as the new primary", async () => {
    const app = await createTestApi({ books: recommendationBooks });

    const response = await app.inject({ method: "POST", url: "/api/recommendations/random" });

    expect(response.statusCode).toBe(200);
    expect(response.json<CurrentRecommendation>()).toMatchObject({
      primary: { bookmeterUrl: "https://bookmeter.com/books/random-candidate" }
    });
  });

  it("returns a conflict when every book is already recommended", async () => {
    const app = await createTestApi({ books: { stacked: recommendationBooks.stacked, wish: [] } });

    const response = await app.inject({ method: "POST", url: "/api/recommendations/random" });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "no_random_candidate" });
  });

  it("returns the requested book as the primary after promotion", async () => {
    const app = await createTestApi({ books: recommendationBooks });
    await app.inject({ method: "POST", url: "/api/recommendations/run" });

    const response = await app.inject({
      method: "POST",
      url: "/api/recommendations/promote",
      payload: { bookmeterUrl: "https://bookmeter.com/books/algebra" }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<CurrentRecommendation>()).toMatchObject({
      primary: { bookmeterUrl: "https://bookmeter.com/books/algebra" }
    });
  });

  it("returns 404 for an unknown book and preserves the current primary", async () => {
    const app = await createTestApi({ books: studyBooks });
    const before = await app.inject({ method: "GET", url: "/api/recommendations/current" });

    expect(before.statusCode).toBe(200);
    expect(before.json<CurrentRecommendation>()).toMatchObject({
      primary: { bookmeterUrl: "https://bookmeter.com/books/category-theory" }
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/recommendations/promote",
      payload: { bookmeterUrl: "https://bookmeter.com/books/unknown" }
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "book_not_found" });

    const after = await app.inject({ method: "GET", url: "/api/recommendations/current" });

    expect(after.statusCode).toBe(200);
    expect(after.json<CurrentRecommendation>().primary).toEqual(before.json<CurrentRecommendation>().primary);
  });

  it.each([{}, { bookmeterUrl: "" }, { bookmeterUrl: 1 }])("rejects an invalid promotion body: %j", async (payload) => {
    const app = await createTestApi({ books: recommendationBooks });

    const response = await app.inject({ method: "POST", url: "/api/recommendations/promote", payload });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "invalid_request" });
  });
});

describe("learning path API", () => {
  async function createPath(
    app: FastifyInstance,
    topic: string,
    planner: LearningPathPlannerInfo["id"] = "anthropic"
  ): Promise<LearningPath> {
    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic, planner }
    });
    expect(response.statusCode).toBe(200);
    return response.json<LearningPath>();
  }

  it("lists planner metadata in configured order", async () => {
    const app = await createTestApi({
      books: studyBooks,
      planners: [createPlanner(openaiInfo), createPlanner(anthropicInfo)]
    });

    const response = await app.inject({ method: "GET", url: "/api/learning-paths/planners" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([openaiInfo, anthropicInfo]);
  });

  it("creates a path with a UUID and UTC timestamp and retrieves it unchanged by ID", async () => {
    const app = await createTestApi({ books: studyBooks, planners: [createPlanner(anthropicInfo)] });

    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic: "圏論", planner: "anthropic" }
    });

    expect(response.statusCode).toBe(200);
    const created = response.json<LearningPath>();
    expect(created).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu),
      createdAt: expect.any(String),
      topic: "圏論",
      overview: "入門書から定義を学びます。",
      stages: [
        {
          title: "入門",
          goal: "関手を理解する",
          books: [
            {
              ...wishBook({
                bookmeterUrl: "https://bookmeter.com/books/category-theory",
                title: "圏論入門",
                author: "著者",
                publisher: "出版社",
                publishedDate: "2025",
                description: "圏と関手を解説します。",
                utokyoLibraryStatus: "available",
                utokyoOpacUrl: "https://example.com/opac/category-theory",
                remoteRank: 1
              }),
              reason: "基礎概念を順に学べます。"
            }
          ]
        }
      ],
      gaps: ["発展的な内容を扱う本がありません。"],
      planner: { id: "anthropic", label: "Claude", modelId: "actual-response-model" }
    });
    expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt);

    const retrieved = await app.inject({ method: "GET", url: `/api/learning-paths/${created.id}` });

    expect(retrieved.statusCode).toBe(200);
    expect(retrieved.json()).toStrictEqual(created);
  });

  it.each(["00000000-0000-4000-8000-000000000000", "not-a-uuid"])("returns 404 for an unknown ID: %s", async (id) => {
    const app = await createTestApi({ books: studyBooks });

    const response = await app.inject({ method: "GET", url: `/api/learning-paths/${id}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "learning_path_not_found" });
  });

  it("returns an empty list when no learning paths are saved", async () => {
    const app = await createTestApi({ books: studyBooks });

    const response = await app.inject({ method: "GET", url: "/api/learning-paths" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual([]);
  });

  it("lists only learning path summaries, newest first", async () => {
    const app = await createTestApi({
      books: studyBooks,
      planners: [createPlanner(anthropicInfo), createPlanner(openaiInfo)]
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    vi.setSystemTime(new Date("2025-01-01T00:00:00.000Z"));
    const first = await createPath(app, "圏論");
    vi.setSystemTime(new Date("2025-01-02T00:00:00.000Z"));
    const second = await createPath(app, "圏論入門", "openai");
    vi.setSystemTime(new Date("2025-01-03T00:00:00.000Z"));
    const third = await createPath(app, "入門");

    const response = await app.inject({ method: "GET", url: "/api/learning-paths" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(
      [third, second, first].map(({ id, topic, createdAt, planner }) => ({ id, topic, createdAt, planner }))
    );
  });

  it("deletes only the requested learning path and returns an empty 204", async () => {
    const app = await createTestApi({ books: studyBooks, planners: [createPlanner(anthropicInfo)] });
    const removed = await createPath(app, "圏論");
    const remaining = await createPath(app, "圏論入門");
    const url = `/api/learning-paths/${removed.id}`;

    const deleted = await app.inject({ method: "DELETE", url });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");

    const retrieved = await app.inject({ method: "GET", url });
    expect(retrieved.statusCode).toBe(404);
    expect(retrieved.json()).toStrictEqual({ error: "learning_path_not_found" });

    const listed = await app.inject({ method: "GET", url: "/api/learning-paths" });
    expect(listed.statusCode).toBe(200);
    const { id, topic, createdAt, planner } = remaining;
    expect(listed.json()).toStrictEqual([{ id, topic, createdAt, planner }]);

    const deletedAgain = await app.inject({ method: "DELETE", url });
    expect(deletedAgain.statusCode).toBe(404);
    expect(deletedAgain.json()).toStrictEqual({ error: "learning_path_not_found" });
  });

  it("returns 404 when deleting an unknown learning path", async () => {
    const app = await createTestApi({ books: studyBooks });

    const response = await app.inject({
      method: "DELETE",
      url: "/api/learning-paths/00000000-0000-4000-8000-000000000000"
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual({ error: "learning_path_not_found" });
  });

  it.each([
    {},
    { topic: "", planner: "anthropic" },
    { topic: "   ", planner: "anthropic" },
    { topic: "圏".repeat(201), planner: "anthropic" },
    { topic: 1, planner: "anthropic" },
    { topic: "圏論" },
    { topic: "圏論", planner: "unknown" }
  ])("rejects invalid bodies with 400: %j", async (payload) => {
    const app = await createTestApi({ books: studyBooks, planners: [createPlanner(anthropicInfo)] });

    const response = await app.inject({ method: "POST", url: "/api/learning-paths", payload });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid_request" });
  });

  it.each([1, 200])("accepts a topic with %i characters and the OpenAI planner", async (length) => {
    const topic = "圏".repeat(length);
    const app = await createTestApi({
      books: { wish: [{ ...studyBookRow, book_title: topic }], stacked: [] },
      planners: [createPlanner(openaiInfo)]
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic, planner: "openai" }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      topic,
      planner: { id: "openai", label: "OpenAI", modelId: "actual-response-model" },
      stages: [{ books: [{ bookmeterUrl: "https://bookmeter.com/books/category-theory", title: topic }] }]
    });
  });

  it("returns a conflict when the requested planner is unavailable", async () => {
    const app = await createTestApi({ books: studyBooks, planners: [createPlanner(openaiInfo)] });

    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic: "圏論", planner: "anthropic" }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "planner_unavailable" });
  });

  it("returns a conflict when there are no candidate books", async () => {
    const app = await createTestApi({ books: { wish: [], stacked: [] }, planners: [createPlanner(anthropicInfo)] });

    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic: "圏論", planner: "anthropic" }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "no_candidates" });
  });

  it("logs the provider cause and returns only the error code with 502", async () => {
    const cause = new Error("private provider response");
    const app = await createTestApi({
      books: studyBooks,
      planners: [{ ...createPlanner(anthropicInfo), plan: () => Promise.reject(cause) }]
    });
    const logError = vi.fn<(...args: readonly unknown[]) => void>();
    app.addHook("onRequest", (request, _reply, done) => {
      const spy = vi.spyOn(request.log, "error").mockImplementation(logError);
      onTestFinished(() => spy.mockRestore());
      done();
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic: "圏論", planner: "anthropic" }
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ error: "planner_failed" });
    expect(logError.mock.calls.flat()).toContainEqual(expect.objectContaining({ err: cause }));
  });

  it("returns 500 when saving a successfully planned path fails", async () => {
    const appDb = openTestAppDb();
    const planner = createPlanner(anthropicInfo);
    const app = await createTestApi(
      {
        books: studyBooks,
        planners: [
          {
            ...planner,
            plan(request) {
              appDb.db.pragma("query_only = ON");
              return planner.plan(request);
            }
          }
        ]
      },
      appDb
    );

    const response = await app.inject({
      method: "POST",
      url: "/api/learning-paths",
      payload: { topic: "圏論", planner: "anthropic" }
    });

    expect(response.statusCode).toBe(500);
  });
});
