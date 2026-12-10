/**
 * bookmeter の各処理フェーズを独立関数として定義する。
 * index.ts はこれらを組み合わせるオーケストレーターに徹する。
 */

import { CSV_EXPORT_COLUMNS } from "../db/constants";
import { buildCsvFileName, getPrevBookList } from "../db/dataLoader";
import { isBookListDifferent } from "../domain/book";
import { fetchBiblioInfo } from "../fetchers";
import { shouldCheckNdlDigital } from "../fetchers/cachePolicy";
import { formatErrorForLog, logFetcherError, logFetcherResultError } from "../fetchers/errors";
import { fetchNdlDigital } from "../fetchers/ndlDigital";
import { exportFile, sleep } from "../libs/utils";
import {
  buildExistingDescriptionMap,
  canFetchKinokuniyaDescription,
  fetchKinokuniyaDescription
} from "../scrapers/kinokuniya";

import { hasDownstreamPhase } from "./executionMode";
import { exportLibraryCsvReports } from "./libraryCsvReports";

import type { ExecutionPlan } from "./executionMode";
import type { BookRepository } from "../db/bookRepository";
import type { RemoteUploader } from "../db/remoteUploader";
import type { BookList } from "../domain/book";
import type { HttpClient } from "../fetchers/httpClient";
import type { FetcherCredentials } from "../fetchers/types";
import type { Bookmaker } from "../scrapers/bookmaker";
import type { Browser } from "puppeteer";

export type PipelineDependencies = {
  repo: BookRepository;
  uploader: RemoteUploader;
  http: HttpClient;
  fetcherCredentials: FetcherCredentials;
  dbFilePath: string;
};

export type LoadedSnapshot = {
  csvPath: string;
  prevBookList: BookList | null;
};

// 既存の wish / stacked テーブルを結合し、bookmeter_url 単位のキャッシュ索引を作る。
export function loadCachedBookIndex(repo: Pick<BookRepository, "load">): BookList {
  const cachedBooksByUrl: BookList = new Map();

  for (const tableName of ["wish", "stacked"] as const) {
    const loadResult = repo.load(tableName);
    if (!loadResult.ok) {
      console.error(`Failed to load ${tableName} cache from SQLite:`, loadResult.err);
      continue;
    }

    for (const [bookmeterUrl, book] of loadResult.value.entries()) {
      if (!cachedBooksByUrl.has(bookmeterUrl)) {
        cachedBooksByUrl.set(bookmeterUrl, book);
      }
    }
  }

  console.log(`Loaded ${cachedBooksByUrl.size} cached books from SQLite.`);
  return cachedBooksByUrl;
}

// 前回実行時のCSVパスと保存済み書誌一覧を読み込む。
export async function loadPreviousSnapshot(plan: ExecutionPlan, repo: BookRepository): Promise<LoadedSnapshot> {
  const csvPath = buildCsvFileName(plan.userId, plan.outputFilePath)[plan.target];
  const prevBookList = await getPrevBookList(csvPath, repo);

  if (prevBookList === null && plan.scrape.type === "local-cache") {
    throw new Error("前回データが存在しないのにローカルキャッシュ実行を行うことは出来ません");
  }

  if (prevBookList === null) {
    console.log(`The previous result is not found. Path: ${csvPath}`);
  }

  return {
    csvPath,
    prevBookList
  };
}

// 実行計画に応じて最新の蔵書一覧を取得する。
export async function collectLatestBookList(
  plan: ExecutionPlan,
  prevBookList: BookList | null,
  browser: Browser | null,
  createBookmaker: (browser: Browser, userId: string) => Bookmaker
): Promise<BookList> {
  if (plan.scrape.type === "local-cache") {
    console.log("Using the previous snapshot as the latest book list");
    return new Map(prevBookList ?? new Map());
  }

  if (browser === null) {
    throw new Error("Browser is required for remote scraping");
  }

  const bookmaker = createBookmaker(browser, plan.userId);
  if (plan.scrape.doLogin) {
    await bookmaker.login();
  }

  const latestBookList = await bookmaker.explore(plan.target, plan.scrape.doLogin);
  if (latestBookList.size === 0) {
    throw new Error(`Scraped 0 books from the ${plan.target} list; stopping before the saved list is overwritten`);
  }

  return latestBookList;
}

// 後続フェーズを実行するかどうかを判定する。
export function shouldRunDownstreamPhases(
  plan: ExecutionPlan,
  prevBookList: BookList | null,
  latestBookList: BookList
): boolean {
  if (!hasDownstreamPhase(plan)) {
    console.log("No downstream phases are enabled. The pipeline will stop after scraping.");
    return false;
  }

  if (plan.phases.compare !== true) {
    console.log("Skipping book list comparison.");
    return true;
  }

  if (plan.refetch.size > 0 || plan.ignoreDiff) {
    console.log("Downstream phases will run regardless of comparison results (--refetch / --ignore-diff).");
    return true;
  }

  if (plan.phases.checkNdlDigital && latestBookList.values().some((book) => shouldCheckNdlDigital(book, false))) {
    console.log("Downstream phases will run because some ISBNs have not been checked in NDL Digital.");
    return true;
  }

  return isBookListDifferent(prevBookList, latestBookList, false);
}

// 必要に応じて書誌情報を補完する。
export async function fetchBiblioPhase(
  plan: ExecutionPlan,
  latestBookList: BookList,
  fetcherCredentials: FetcherCredentials,
  http: HttpClient,
  cachedBookUrls: ReadonlySet<string>
): Promise<BookList> {
  if (plan.phases.fetchBiblio !== true) {
    console.log("Skipping bibliographic information fetch.");
    return latestBookList;
  }

  try {
    console.log("Fetching bibliographic information");
    return await fetchBiblioInfo(latestBookList, fetcherCredentials, http, {
      cachedBookUrls,
      refetchBiblio: plan.refetch.has("biblio"),
      refetchHoldings: plan.refetch.has("holdings")
    });
  } catch (error) {
    console.error(`Error fetching bibliographic information: ${formatErrorForLog(error)}`);
    return latestBookList;
  }
}

// 紀伊國屋書店の説明文を取得して一覧とDBを更新する。
export async function crawlDescriptionPhase(
  plan: ExecutionPlan,
  latestBookList: BookList,
  prevBookList: BookList | null,
  repo: Pick<BookRepository, "load" | "updateDescription">,
  browser: Browser | null
): Promise<void> {
  if (plan.phases.crawlDescriptions !== true) {
    console.log("Skipping Kinokuniya crawl.");
    return;
  }

  if (browser === null) {
    throw new Error("Browser is required for Kinokuniya crawling");
  }

  console.log("Crawling Kinokuniya for book descriptions");

  const existingDescriptions = buildExistingDescriptionMap(plan.target, repo.load(plan.target));
  console.log(`Loaded ${existingDescriptions.size} existing descriptions from database.`);
  const refetchDescription = plan.refetch.has("description");
  const newBookUrls: Set<string> | null =
    prevBookList === null ? null : new Set([...latestBookList.keys()].filter((url) => !prevBookList.has(url)));

  const page = await browser.newPage();

  try {
    for (const book of latestBookList.values()) {
      const identifier = book.isbn_or_asin;

      if (identifier === "") {
        console.log(`Skipping book with missing ISBN/ASIN: ${book.book_title}`);
        continue;
      }

      if (!canFetchKinokuniyaDescription(identifier)) {
        continue;
      }

      const cachedDescription = existingDescriptions.get(identifier);
      if (cachedDescription !== undefined) {
        latestBookList.set(book.bookmeter_url, { ...book, description: cachedDescription });
        if (!refetchDescription) {
          continue;
        }
      }

      const isNewBook = newBookUrls === null || newBookUrls.has(book.bookmeter_url);
      if (!refetchDescription && !isNewBook && plan.scrape.type !== "local-cache") {
        continue;
      }

      const description = await fetchKinokuniyaDescription(page, identifier);
      latestBookList.set(book.bookmeter_url, { ...book, description });

      if (plan.phases.persist) {
        repo.updateDescription(plan.target, identifier, description);
      }
    }
  } finally {
    await page.close();
  }
}

const NDL_DIGITAL_CHECK_LIMIT = 300;
const NDL_DIGITAL_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000, 60_000, 60_000];
const NDL_DIGITAL_PROGRESS_INTERVAL = 25;

// ISBN でデジコレの収録状況を直列に調べ、判定できた本だけを更新する。
export async function checkNdlDigitalPhase(
  plan: ExecutionPlan,
  latestBookList: BookList,
  http: Pick<HttpClient, "getSafe">,
  wait: (ms: number) => Promise<void> = sleep
): Promise<void> {
  if (!plan.phases.checkNdlDigital) {
    return;
  }

  const refetch = plan.refetch.has("digital");
  const books = [...latestBookList.values().filter((book) => shouldCheckNdlDigital(book, refetch))];
  let found = 0;
  let notFound = 0;
  let communicationErrors = 0;
  let unexpectedResponses = 0;
  let attempted = 0;
  const target = refetch ? books.length : Math.min(books.length, NDL_DIGITAL_CHECK_LIMIT);

  for (const book of books) {
    if (!refetch && attempted === NDL_DIGITAL_CHECK_LIMIT) {
      break;
    }
    if (attempted % NDL_DIGITAL_PROGRESS_INTERVAL === 0) {
      console.log(
        `NDL Digital 進捗: ${attempted}/${target} 冊（収録あり ${found}、収録なし ${notFound}、通信の失敗 ${communicationErrors}、想定外の応答 ${unexpectedResponses}）`
      );
    }
    attempted++;

    try {
      if (attempted > 1) {
        await wait(1_000);
      }

      let result = await fetchNdlDigital(book, http);
      for (const delay of NDL_DIGITAL_RETRY_DELAYS_MS) {
        if (result.ok || result.err.context.type !== "apiError" || result.err.context.status !== 429) {
          break;
        }
        await wait(delay);
        result = await fetchNdlDigital(book, http);
      }

      if (!result.ok) {
        const { context } = result.err;
        logFetcherResultError(result.err, book.bookmeter_url);
        if (context.type === "unexpectedResponse") {
          unexpectedResponses++;
        } else {
          communicationErrors++;
        }
        if (context.type === "apiError" && context.status === 429) {
          break;
        }
        continue;
      }

      const { access, url } = result.value;
      latestBookList.set(book.bookmeter_url, { ...book, ndl_digital_access: access, ndl_digital_url: url });
      if (access === "none") {
        notFound++;
      } else {
        found++;
      }
    } catch (error) {
      communicationErrors++;
      logFetcherError(error, "NDL", book.bookmeter_url);
    }
  }

  console.log(
    `NDL Digital: 収録あり ${found}、収録なし ${notFound}、通信の失敗 ${communicationErrors}、想定外の応答 ${unexpectedResponses}、未着手 ${books.length - attempted}`
  );
}

// 最新の蔵書一覧をSQLiteに保存する。
export function persistPhase(
  plan: ExecutionPlan,
  latestBookList: BookList,
  repo: Pick<BookRepository, "save">
): boolean {
  if (plan.phases.persist !== true) {
    console.log("Skipping SQLite persistence.");
    return false;
  }

  console.log("Saving data to SQLite database");
  const saveResult = repo.save(latestBookList, plan.target);

  if (!saveResult.ok) {
    console.error("Error saving to database:", saveResult.err);
    return false;
  }

  return true;
}

// 保存結果に応じてCSVを出力する。
export async function exportCsvPhase(
  plan: ExecutionPlan,
  csvPath: string,
  latestBookList: BookList,
  repo: Pick<BookRepository, "exportToCsv">,
  hasPersisted: boolean
): Promise<void> {
  if (plan.phases.exportCsv !== true) {
    console.log("Skipping CSV export.");
    return;
  }

  if (hasPersisted) {
    console.log("Generating CSV from SQLite database");
    const exportResult = await repo.exportToCsv(plan.target, csvPath, CSV_EXPORT_COLUMNS[plan.target]);

    if (exportResult.ok) {
      console.log(`Finished writing ${csvPath}`);
      return;
    }

    console.error("Error exporting CSV:", exportResult.err);
    console.log("Falling back to direct CSV export");
  } else {
    console.log("Exporting CSV directly from the in-memory book list");
  }

  try {
    const columns = CSV_EXPORT_COLUMNS[plan.target];
    const payload = Array.from(latestBookList.values(), (book) =>
      Object.fromEntries(columns.map((column) => [column, book[column]]))
    );

    await exportFile({
      fileName: csvPath,
      payload,
      targetType: "csv",
      mode: "overwrite"
    });
    console.log(`Finished fallback writing to ${csvPath}`);
  } catch (csvError) {
    console.error("Error in fallback CSV export:", csvError);
  }
}

// wish の所蔵分類CSVを生成する。
export async function exportLibraryCsvReportsPhase(plan: ExecutionPlan, latestBookList: BookList): Promise<void> {
  if (plan.target !== "wish") {
    console.log("Skipping library CSV reports for non-wish target.");
    return;
  }

  if (plan.phases.exportCsv !== true) {
    console.log("Skipping library CSV reports because CSV export is disabled.");
    return;
  }

  console.log("Generating library CSV reports for wish list");
  await exportLibraryCsvReports(latestBookList);
}

// 保存済みのSQLiteファイルをリモートへアップロードする。
export async function uploadPhase(
  plan: ExecutionPlan,
  uploader: RemoteUploader,
  dbFilePath: string,
  hasPersisted: boolean
): Promise<void> {
  if (plan.phases.uploadDb !== true) {
    console.log("Skipping database upload.");
    return;
  }

  if (!hasPersisted) {
    console.log("Skipping database upload because persistence did not run successfully.");
    return;
  }

  const uploadResult = await uploader.upload(dbFilePath);
  if (!uploadResult.ok) {
    console.error("Error uploading database:", uploadResult.err);
  }
}
