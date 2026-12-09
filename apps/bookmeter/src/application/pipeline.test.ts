import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { createDrizzleBookRepository } from "../db/bookRepository";
import { createDbClient } from "../db/client";
import { HttpError } from "../fetchers/errors";
import { Err, Ok } from "../libs/lib";
import { fetchKinokuniyaDescription } from "../scrapers/kinokuniya";
import { makeBook, toBookList } from "../testing/books";

import {
  checkNdlDigitalPhase,
  collectLatestBookList,
  crawlDescriptionPhase,
  persistPhase,
  shouldRunDownstreamPhases
} from "./pipeline";

import type { ExecutionPlan } from "./executionMode";
import type { BookRepository } from "../db/bookRepository";
import type { ASIN, ISBN10 } from "../domain/isbn";
import type { HttpClient } from "../fetchers/httpClient";
import type { Result } from "../libs/lib";
import type { Bookmaker } from "../scrapers/bookmaker";
import type * as Kinokuniya from "../scrapers/kinokuniya";
import type { Browser } from "puppeteer";
import type { Mock } from "vitest";

vi.mock("../scrapers/kinokuniya", async () => {
  const actual = await vi.importActual<typeof Kinokuniya>("../scrapers/kinokuniya");

  return {
    ...actual,
    fetchKinokuniyaDescription: vi.fn()
  };
});

const makeExecutionPlan = (overrides: Partial<ExecutionPlan> = {}): ExecutionPlan => {
  return {
    refetch: new Set(),
    ignoreDiff: false,
    target: "stacked",
    userId: "1003258",
    outputFilePath: null,
    modeName: "sync",
    scrape: { type: "remote", doLogin: true },
    phases: {
      compare: true,
      fetchBiblio: true,
      crawlDescriptions: true,
      checkNdlDigital: true,
      persist: true,
      exportCsv: true,
      uploadDb: true
    },
    ...overrides
  };
};

const fetchKinokuniyaDescriptionMock = vi.mocked(fetchKinokuniyaDescription);

const createDescriptionTestContext = (
  plan: ExecutionPlan
): {
  browser: Browser;
  repo: BookRepository;
} => {
  const closePage = vi.fn().mockResolvedValue(undefined);
  const newPage = vi.fn().mockResolvedValue({ close: closePage });
  const repo = createDrizzleBookRepository(createDbClient(":memory:"));
  expect(repo.save(new Map(), plan.target)).toEqual(Ok(undefined));

  onTestFinished(() => {
    expect(closePage).toHaveBeenCalledTimes(newPage.mock.calls.length);
  });

  return {
    browser: { newPage } as unknown as Browser,
    repo
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchKinokuniyaDescriptionMock.mockResolvedValue("fetched-description");
});

describe("collectLatestBookList", () => {
  it("rejects an empty remote list with the target in the error after awaiting login", async () => {
    const plan = makeExecutionPlan({ target: "wish", scrape: { type: "remote", doLogin: true } });
    let loginCompleted = false;
    const bookmaker = {
      login: async () => {
        await Promise.resolve();
        loginCompleted = true;
      },
      explore: () => {
        expect(loginCompleted).toBe(true);
        return Promise.resolve(new Map());
      }
    } as unknown as Bookmaker;

    await expect(collectLatestBookList(plan, null, {} as Browser, () => bookmaker)).rejects.toThrow(plan.target);
  });

  it("returns the same non-empty remote list", async () => {
    const plan = makeExecutionPlan({ scrape: { type: "remote", doLogin: false } });
    const bookList = toBookList([makeBook("scraped-book")]);
    const bookmaker = {
      explore: () => Promise.resolve(bookList)
    } as unknown as Bookmaker;

    await expect(collectLatestBookList(plan, null, {} as Browser, () => bookmaker)).resolves.toBe(bookList);
  });
});

describe("shouldRunDownstreamPhases", () => {
  it("continues when refetch is enabled even if the list is unchanged", () => {
    const plan = makeExecutionPlan({ refetch: new Set(["holdings"]) });
    const bookList = toBookList([makeBook("same-1", { ndl_digital_access: "none" })]);

    expect(shouldRunDownstreamPhases(plan, bookList, bookList)).toBe(true);
  });

  it("continues when ignoreDiff is enabled even if the list is unchanged", () => {
    const plan = makeExecutionPlan({ ignoreDiff: true });
    const bookList = toBookList([makeBook("same-1", { ndl_digital_access: "none" })]);

    expect(shouldRunDownstreamPhases(plan, bookList, bookList)).toBe(true);
  });

  it("continues when the remote order differs from the local snapshot", () => {
    const plan = makeExecutionPlan();

    expect(
      shouldRunDownstreamPhases(
        plan,
        toBookList([
          makeBook("old-1", { ndl_digital_access: "none" }),
          makeBook("old-2", { ndl_digital_access: "none" })
        ]),
        toBookList([
          makeBook("old-2", { ndl_digital_access: "none" }),
          makeBook("old-1", { ndl_digital_access: "none" })
        ])
      )
    ).toBe(true);
  });

  it("continues on an unchanged list when an ISBN still needs an NDL Digital check", () => {
    const syncPlan = makeExecutionPlan();
    const plan = {
      ...syncPlan,
      phases: {
        compare: true,
        checkNdlDigital: true,
        fetchBiblio: false,
        crawlDescriptions: false,
        persist: false,
        exportCsv: false,
        uploadDb: false
      }
    };
    const bookList = toBookList([makeBook("same-isbn")]);

    expect(shouldRunDownstreamPhases(plan, bookList, bookList)).toBe(true);
  });

  it("stops on an unchanged list when only an ASIN remains unchecked", () => {
    const plan = makeExecutionPlan();
    const bookList = toBookList([
      makeBook("same-isbn", { ndl_digital_access: "none" }),
      makeBook("same-asin", { isbn_or_asin: "B01N6EEG4O" as ASIN })
    ]);

    expect(shouldRunDownstreamPhases(plan, bookList, bookList)).toBe(false);
  });
});

describe("crawlDescriptionPhase", () => {
  it("skips fetching for existing books without cached descriptions in a remote run", async () => {
    const plan = makeExecutionPlan();
    const latestBookList = toBookList([makeBook("existing-book")]);
    const prevBookList = toBookList([makeBook("existing-book")]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    expect(fetchKinokuniyaDescriptionMock).not.toHaveBeenCalled();
    expect(latestBookList).toEqual(toBookList([makeBook("existing-book")]));
    expect(repo.load(plan.target)).toEqual(Ok(toBookList([makeBook("existing-book")])));
  });

  it("fetches new-book descriptions and saves them in the persist phase", async () => {
    const plan = makeExecutionPlan();
    const latestBookList = toBookList([makeBook("new-book")]);
    const prevBookList = toBookList([makeBook("existing-book", { isbn_or_asin: "0306406152" as ISBN10 })]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    const expectedBooks = toBookList([makeBook("new-book", { description: "fetched-description" })]);
    expect(latestBookList).toEqual(expectedBooks);
    expect(persistPhase(plan, latestBookList, repo)).toBe(true);
    expect(repo.load(plan.target)).toEqual(Ok(expectedBooks));
  });

  it("reuses cached descriptions without fetching in a remote run", async () => {
    const plan = makeExecutionPlan();
    const latestBookList = toBookList([makeBook("existing-book")]);
    const prevBookList = toBookList([makeBook("existing-book", { description: "cached-description" })]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    const expectedBooks = toBookList([makeBook("existing-book", { description: "cached-description" })]);
    expect(fetchKinokuniyaDescriptionMock).not.toHaveBeenCalled();
    expect(latestBookList).toEqual(expectedBooks);
    expect(repo.load(plan.target)).toEqual(Ok(expectedBooks));
  });

  it("replaces cached descriptions in the list and database when description refetch is enabled", async () => {
    const plan = makeExecutionPlan({ refetch: new Set(["description"]) });
    const latestBookList = toBookList([makeBook("existing-book")]);
    const prevBookList = toBookList([makeBook("existing-book", { description: "cached-description" })]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    const expectedBooks = toBookList([makeBook("existing-book", { description: "fetched-description" })]);
    expect(latestBookList).toEqual(expectedBooks);
    expect(repo.load(plan.target)).toEqual(Ok(expectedBooks));
  });

  it("fetches all descriptions without a previous snapshot and saves them in the persist phase", async () => {
    const plan = makeExecutionPlan();
    const latestBookList = toBookList([
      makeBook("first-run-japanese-book"),
      makeBook("first-run-foreign-book", { isbn_or_asin: "0306406152" as ISBN10 })
    ]);
    const { browser, repo } = createDescriptionTestContext(plan);
    fetchKinokuniyaDescriptionMock.mockImplementation((_page, identifier) =>
      Promise.resolve(`description:${identifier}`)
    );

    await crawlDescriptionPhase(plan, latestBookList, null, repo, browser);

    const expectedBooks = toBookList([
      makeBook("first-run-japanese-book", { description: "description:4062938428" }),
      makeBook("first-run-foreign-book", {
        isbn_or_asin: "0306406152" as ISBN10,
        description: "description:0306406152"
      })
    ]);
    expect(latestBookList).toEqual(expectedBooks);
    expect(persistPhase(plan, latestBookList, repo)).toBe(true);
    expect(repo.load(plan.target)).toEqual(Ok(expectedBooks));
  });

  it("fills a missing description for an existing book in a local-cache run", async () => {
    const plan = makeExecutionPlan({ modeName: "custom", scrape: { type: "local-cache" } });
    const latestBookList = toBookList([makeBook("existing-book")]);
    const prevBookList = toBookList([makeBook("existing-book")]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    const expectedBooks = toBookList([makeBook("existing-book", { description: "fetched-description" })]);
    expect(latestBookList).toEqual(expectedBooks);
    expect(repo.load(plan.target)).toEqual(Ok(expectedBooks));
  });

  it.each([
    { services: ["biblio"] as const },
    { services: ["holdings"] as const },
    { services: ["biblio", "holdings"] as const }
  ])("does not refetch cached descriptions for $services", async ({ services }) => {
    const plan = makeExecutionPlan({ refetch: new Set(services) });
    const latestBookList = toBookList([makeBook("existing-book")]);
    const prevBookList = toBookList([makeBook("existing-book", { description: "cached-description" })]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    const expectedBooks = toBookList([makeBook("existing-book", { description: "cached-description" })]);
    expect(fetchKinokuniyaDescriptionMock).not.toHaveBeenCalled();
    expect(latestBookList).toEqual(expectedBooks);
    expect(repo.load(plan.target)).toEqual(Ok(expectedBooks));
  });

  it("updates only the list when persistence is disabled", async () => {
    const syncPlan = makeExecutionPlan({ refetch: new Set(["description"]) });
    const plan = { ...syncPlan, phases: { ...syncPlan.phases, persist: false } };
    const latestBookList = toBookList([makeBook("existing-book")]);
    const prevBookList = toBookList([makeBook("existing-book", { description: "cached-description" })]);
    const { browser, repo } = createDescriptionTestContext(plan);
    expect(repo.save(prevBookList, plan.target)).toEqual(Ok(undefined));

    await crawlDescriptionPhase(plan, latestBookList, prevBookList, repo, browser);

    expect(latestBookList).toEqual(toBookList([makeBook("existing-book", { description: "fetched-description" })]));
    expect(repo.load(plan.target)).toEqual(
      Ok(toBookList([makeBook("existing-book", { description: "cached-description" })]))
    );
  });
});

describe("checkNdlDigitalPhase", () => {
  const found = `<searchRetrieveResponse><records><record><recordData><rdf:RDF>
    <dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000039-I13176988#item">
      <rdfs:seeAlso rdf:resource="https://dl.ndl.go.jp/pid/13176988"/>
      <dcterms:accessRights>インターネット公開</dcterms:accessRights>
    </dcndl:Item>
  </rdf:RDF></recordData></record></records></searchRetrieveResponse>`;
  const notFound = `<searchRetrieveResponse><diagnostics><diagnostic>
    <message>Record does not exist</message>
  </diagnostic></diagnostics></searchRetrieveResponse>`;
  const rateLimited = Err(new HttpError({ source: "NDL", status: 429 }));
  const noWait = (): Promise<void> => Promise.resolve();

  type GetSruResponse = (url: string) => Promise<Result<string, HttpError>>;

  function makeDigitalClient(): { get: Mock<GetSruResponse>; http: Pick<HttpClient, "getSafe"> } {
    const get = vi.fn<GetSruResponse>();
    return {
      get,
      http: { getSafe: async <T>(url: string) => (await get(url)) as Result<T, HttpError> }
    };
  }

  it("records both outcomes and persists them in the selected table", async () => {
    const plan = makeExecutionPlan();
    const { get, http } = makeDigitalClient();
    get.mockResolvedValueOnce(Ok(found)).mockResolvedValueOnce(Ok(notFound));
    const availableBook = makeBook("available", { isbn_or_asin: "4120021211" as ISBN10 });
    const missingBook = makeBook("missing", { isbn_or_asin: "4065259797" as ISBN10 });
    const books = toBookList([availableBook, missingBook]);
    const repo = createDrizzleBookRepository(createDbClient(":memory:"));

    await checkNdlDigitalPhase(plan, books, http, noWait);

    expect(persistPhase(plan, books, repo)).toBe(true);
    expect(repo.load("stacked")).toEqual(
      Ok(
        toBookList([
          { ...availableBook, ndl_digital_access: "internet", ndl_digital_url: "https://dl.ndl.go.jp/pid/13176988" },
          { ...missingBook, ndl_digital_access: "none", ndl_digital_url: "" }
        ])
      )
    );
  });

  it("retries the same ISBN after HTTP 429 and resets the backoff for the next book", async () => {
    const { get, http } = makeDigitalClient();
    for (let i = 0; i < 9; i++) {
      get.mockResolvedValueOnce(rateLimited);
    }
    get.mockResolvedValueOnce(Ok(found)).mockResolvedValueOnce(rateLimited).mockResolvedValueOnce(Ok(notFound));
    const availableBook = makeBook("available", { isbn_or_asin: "4120021211" as ISBN10 });
    const missingBook = makeBook("missing", { isbn_or_asin: "4065259797" as ISBN10 });
    const books = toBookList([availableBook, missingBook]);
    const wait = vi.fn(noWait);
    const log = vi.spyOn(console, "log");
    onTestFinished(() => {
      log.mockRestore();
    });

    await checkNdlDigitalPhase(makeExecutionPlan(), books, http, wait);

    expect(books).toEqual(
      toBookList([
        { ...availableBook, ndl_digital_access: "internet", ndl_digital_url: "https://dl.ndl.go.jp/pid/13176988" },
        { ...missingBook, ndl_digital_access: "none" }
      ])
    );
    expect(wait.mock.calls).toEqual([
      [2_000],
      [4_000],
      [8_000],
      [16_000],
      [32_000],
      [60_000],
      [60_000],
      [60_000],
      [60_000],
      [1_000],
      [2_000]
    ]);
    expect(get.mock.calls.map(([url]) => new URL(url).searchParams.get("query")?.match(/isbn="([^"]+)"/)?.[1])).toEqual(
      [...Array.from({ length: 10 }, () => "4120021211"), "4065259797", "4065259797"]
    );
    expect(log).toHaveBeenCalledWith("NDL Digital: 収録あり 1、収録なし 1、通信の失敗 0、想定外の応答 0、未着手 0");
  });

  it("stops after ten consecutive HTTP 429 responses without updating that book or later books", async () => {
    const { get, http } = makeDigitalClient();
    get.mockResolvedValueOnce(Ok(notFound));
    for (let i = 0; i < 10; i++) {
      get.mockResolvedValueOnce(rateLimited);
    }
    get.mockResolvedValue(Ok(found));
    const firstBook = makeBook("first");
    const rateLimitedBook = makeBook("rate-limited", { isbn_or_asin: "0306406152" as ISBN10 });
    const remainingBook = makeBook("remaining", { isbn_or_asin: "4120021211" as ISBN10 });
    const books = toBookList([firstBook, rateLimitedBook, remainingBook]);

    const log = vi.spyOn(console, "log");
    onTestFinished(() => {
      log.mockRestore();
    });

    await checkNdlDigitalPhase(makeExecutionPlan(), books, http, noWait);

    expect(books).toEqual(toBookList([{ ...firstBook, ndl_digital_access: "none" }, rateLimitedBook, remainingBook]));
    expect(get).toHaveBeenCalledTimes(11);
    expect(log).toHaveBeenCalledWith("NDL Digital: 収録あり 0、収録なし 1、通信の失敗 1、想定外の応答 0、未着手 1");
  });

  it.each([
    { refetch: false, newlyChecked: 300, requests: 300 },
    { refetch: true, newlyChecked: 302, requests: 303 }
  ])("checks $requests of 303 ISBNs with digital refetch=$refetch", async ({ refetch, newlyChecked, requests }) => {
    const plan = makeExecutionPlan({ refetch: new Set(refetch ? ["digital"] : []) });
    const { get, http } = makeDigitalClient();
    get.mockResolvedValue(Ok(notFound));
    const cachedBook = makeBook("cached", {
      ndl_digital_access: "soshin",
      ndl_digital_url: "https://dl.ndl.go.jp/pid/13176988"
    });
    const uncheckedBooks = Array.from({ length: 302 }, (_, index) =>
      makeBook(`unchecked-${index}`, { isbn_or_asin: String(4060000000 + index) as ISBN10 })
    );
    const books = toBookList([cachedBook, ...uncheckedBooks]);
    const log = vi.spyOn(console, "log");
    onTestFinished(() => {
      log.mockRestore();
    });

    await checkNdlDigitalPhase(plan, books, http, noWait);

    expect(get).toHaveBeenCalledTimes(requests);
    expect([...books.values()]).toEqual([
      refetch ? { ...cachedBook, ndl_digital_access: "none", ndl_digital_url: "" } : cachedBook,
      ...uncheckedBooks.map((book, index) => (index < newlyChecked ? { ...book, ndl_digital_access: "none" } : book))
    ]);
    expect(log).toHaveBeenCalledWith(
      `NDL Digital: 収録あり 0、収録なし ${requests}、通信の失敗 0、想定外の応答 0、未着手 ${302 - newlyChecked}`
    );
  });

  it("leaves a book unchecked on a connection failure and processes the next book", async () => {
    const { get, http } = makeDigitalClient();
    get.mockResolvedValueOnce(Err(new HttpError({ source: "NDL" }))).mockResolvedValueOnce(Ok(notFound));
    const failedBook = makeBook("offline");
    const nextBook = makeBook("not-found", { isbn_or_asin: "4065259797" as ISBN10 });
    const books = toBookList([failedBook, nextBook]);

    await checkNdlDigitalPhase(makeExecutionPlan(), books, http, noWait);

    expect(books).toEqual(toBookList([failedBook, { ...nextBook, ndl_digital_access: "none" }]));
  });

  it("keeps the previously recorded access and URL when a digital refetch fails", async () => {
    const plan = makeExecutionPlan({ refetch: new Set(["digital"]) });
    const { get, http } = makeDigitalClient();
    get.mockRejectedValueOnce(new Error("Connection closed"));
    const checkedBook = makeBook("already-checked", {
      ndl_digital_access: "soshin",
      ndl_digital_url: "https://dl.ndl.go.jp/pid/13176988"
    });
    const books = toBookList([checkedBook]);

    await checkNdlDigitalPhase(plan, books, http, noWait);

    expect(get).toHaveBeenCalledOnce();
    expect(books).toEqual(toBookList([checkedBook]));
  });
});
