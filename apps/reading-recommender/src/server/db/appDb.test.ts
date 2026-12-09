import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { expect, it, onTestFinished } from "vitest";

import { getSnapshotsByUrls, openAppDb } from "./appDb";

it("opens an old snapshot database without losing existing books", () => {
  const dir = mkdtempSync(join(tmpdir(), "reading-recommender-app-db-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, "app.sqlite");
  const bookmeterUrl = "https://bookmeter.example/legacy";
  const legacyDb = new Database(dbPath);
  try {
    legacyDb.exec(`CREATE TABLE book_snapshot (
      bookmeter_url TEXT PRIMARY KEY,
      isbn_or_asin TEXT,
      book_title TEXT NOT NULL,
      author TEXT NOT NULL,
      publisher TEXT NOT NULL,
      published_date TEXT NOT NULL,
      description TEXT NOT NULL,
      in_wish INTEGER NOT NULL,
      in_stacked INTEGER NOT NULL,
      sophia_library_status TEXT NOT NULL DEFAULT 'unknown',
      utokyo_library_status TEXT NOT NULL DEFAULT 'unknown',
      sophia_opac_url TEXT NOT NULL DEFAULT '',
      utokyo_opac_url TEXT NOT NULL DEFAULT '',
      wish_rowid INTEGER,
      stacked_rowid INTEGER,
      remote_rank INTEGER NOT NULL,
      remote_rank_source TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      last_scan_run_id INTEGER NOT NULL
    );`);
    legacyDb
      .prepare(
        `INSERT INTO book_snapshot (
          bookmeter_url, book_title, author, publisher, published_date, description, in_wish, in_stacked,
          wish_rowid, remote_rank, remote_rank_source, content_hash, first_seen_at, last_seen_at, last_scan_run_id
        ) VALUES (?, '旧形式の本', '', '', '', '', 1, 0, 1, 1, 'wish', 'old-hash', '2024-01-01', '2024-01-01', 1)`
      )
      .run(bookmeterUrl);
  } finally {
    legacyDb.close();
  }

  const appDb = openAppDb(dbPath);
  onTestFinished(() => appDb.close());

  expect(getSnapshotsByUrls(appDb.db, [bookmeterUrl])).toMatchObject([
    { bookmeterUrl, title: "旧形式の本", inWish: true, ndlDigitalAccess: "unknown", ndlDigitalUrl: "" }
  ]);
});
