import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { parse } from "papaparse";
import { describe, expect, it, onTestFinished } from "vitest";

import { unwrap } from "../libs/lib";
import { makeBook, toBookList } from "../testing/books";
import { sourceBooksContract } from "../testing/sourceBooksContract";

import { createDrizzleBookRepository } from "./bookRepository";
import { createDbClient } from "./client";

const createTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "bookmeter-repo-test-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

describe("createDrizzleBookRepository", () => {
  it.each([
    { state: "neither table", legacyTables: [] },
    { state: "only wish", legacyTables: ["wish"] },
    { state: "both tables", legacyTables: ["wish", "stacked"] }
  ])("loads both lists after initializing a database with $state", ({ legacyTables }) => {
    const db = createDbClient(":memory:");
    for (const tableName of legacyTables) {
      const table = sql.identifier(tableName);
      db.run(sql`CREATE TABLE ${table} (
        bookmeter_url TEXT PRIMARY KEY,
        isbn_or_asin TEXT,
        book_title TEXT,
        author TEXT,
        publisher TEXT,
        published_date TEXT,
        sophia_opac TEXT,
        utokyo_opac TEXT,
        exist_in_Sophia TEXT,
        exist_in_UTokyo TEXT,
        sophia_mathlib_opac TEXT,
        description TEXT
        ${tableName === "wish" ? sql`, book_volume TEXT` : sql``}
      )`);
      db.run(
        sql`INSERT INTO ${table} (bookmeter_url, isbn_or_asin, book_title, description, exist_in_Sophia)
            VALUES (${`old-${tableName}`}, '4062938428', 'Old title', 'Saved description', 'Yes')`
      );
    }

    const repo = createDrizzleBookRepository(db);

    for (const tableName of ["wish", "stacked"] as const) {
      const books = unwrap(repo.load(tableName));
      if (!legacyTables.includes(tableName)) {
        expect(books.size).toBe(0);
        continue;
      }

      expect([...books.values()]).toMatchObject([
        {
          bookmeter_url: `old-${tableName}`,
          isbn_or_asin: "4062938428",
          book_title: "Old title",
          description: "Saved description",
          exist_in_sophia: "Yes",
          ndl_digital_access: "",
          ndl_digital_url: ""
        }
      ]);
      expect(repo.save(books, tableName).ok).toBe(true);
      expect(unwrap(repo.load(tableName))).toEqual(books);
    }
  });

  it("loads books in the same order as the latest remote snapshot", () => {
    const repo = createDrizzleBookRepository(createDbClient(":memory:"));

    expect(repo.save(toBookList([makeBook("old-1"), makeBook("old-2")]), "wish").ok).toBe(true);
    expect(repo.save(toBookList([makeBook("new-1"), makeBook("old-1"), makeBook("old-2")]), "wish").ok).toBe(true);

    const loadResult = repo.load("wish");
    if (!loadResult.ok) {
      expect.fail(loadResult.err.message);
    }

    expect([...loadResult.value.keys()]).toEqual(["new-1", "old-1", "old-2"]);
  });

  it("exports CSV in remote order and preserves cached descriptions when reordering", async () => {
    const repo = createDrizzleBookRepository(createDbClient(":memory:"));
    const outputDir = await createTempDir();
    const csvPath = join(outputDir, "wish.csv");

    expect(
      repo.save(toBookList([makeBook("old-1", { description: "cached-description" }), makeBook("old-2")]), "wish").ok
    ).toBe(true);
    expect(repo.save(toBookList([makeBook("new-1"), makeBook("old-1"), makeBook("old-2")]), "wish").ok).toBe(true);

    const loadResult = repo.load("wish");
    if (!loadResult.ok) {
      expect.fail(loadResult.err.message);
    }

    expect(loadResult.value.get("old-1")?.description).toBe("cached-description");

    const exportResult = await repo.exportToCsv("wish", csvPath, ["bookmeter_url", "book_title"]);
    if (!exportResult.ok) {
      expect.fail(exportResult.err.message);
    }

    const csv = await readFile(csvPath, "utf-8");
    const parsed = parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    expect(parsed.errors).toEqual([]);
    expect(parsed.data.map((row) => row.bookmeter_url)).toEqual(["new-1", "old-1", "old-2"]);
  });

  it("exports every book in input order and preserves not-found placeholder titles", async () => {
    const repo = createDrizzleBookRepository(createDbClient(":memory:"));
    const outputDir = await createTempDir();
    const csvPath = join(outputDir, "wish.csv");
    const books = [
      makeBook("normal-1"),
      ...sourceBooksContract.placeholderTitles.map((title, index) =>
        makeBook(`not-found-${index}`, { book_title: title })
      ),
      makeBook("normal-2")
    ];

    expect(repo.save(toBookList(books), "wish").ok).toBe(true);

    const exportResult = await repo.exportToCsv("wish", csvPath, ["bookmeter_url", "book_title"]);
    if (!exportResult.ok) {
      expect.fail(exportResult.err.message);
    }

    const csv = await readFile(csvPath, "utf-8");
    const parsed = parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    expect(parsed.errors).toEqual([]);
    expect(parsed.data).toEqual(books.map(({ bookmeter_url, book_title }) => ({ bookmeter_url, book_title })));
  });
});
