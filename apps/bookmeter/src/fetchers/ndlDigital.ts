/**
 * NDL サーチの SRU API で ISBN を照合し、デジコレの収録と公開範囲を判定する。
 * 複数の資料がある場合は公開範囲が最も広い先頭の資料を返す。
 */

import { XMLParser } from "fast-xml-parser";

import { NDL_DIGITAL_ACCESS_LEVELS } from "../domain/book";
import { Err, Ok, mapResultErr } from "../libs/lib";

import { FetcherError, httpToFetcherError } from "./errors";

import type { HttpClient } from "./httpClient";
import type { Book, NdlDigitalAccess } from "../domain/book";
import type { Result } from "../libs/lib";

type AvailableAccess = (typeof NDL_DIGITAL_ACCESS_LEVELS)[number];
type NdlDigitalResult = { access: Exclude<NdlDigitalAccess, "">; url: string };

type DigitalItem = {
  "@_rdf:about"?: string;
  "rdfs:seeAlso"?: { "@_rdf:resource"?: string }[];
  "dcterms:accessRights"?: string[];
};

type SruResponse = {
  searchRetrieveResponse?: {
    diagnostics?: { diagnostic?: { message?: string } };
    records?: {
      record?: { recordData?: { "rdf:RDF"?: { "dcndl:Item"?: DigitalItem[] } } }[];
    };
  };
};

const ACCESS_RIGHTS: Record<AvailableAccess, string> = {
  internet: "インターネット公開",
  soshin: "図書館・個人送信対象",
  kannai: "国立国会図書館内限定公開"
};
const DIGITAL_PID_URL = /^https:\/\/dl\.ndl\.go\.jp\/pid\/\d+$/;
const SRU_ARRAY_ELEMENTS = ["record", "dcndl:Item", "rdfs:seeAlso", "dcterms:accessRights"];

const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  trimValues: false,
  isArray: (name) => SRU_ARRAY_ELEMENTS.includes(name)
});

export function buildNdlDigitalSearchUrl(isbn: string): string {
  const query = encodeURIComponent(`isbn="${isbn}" AND dpid any "ndl-dl ndl-dl-online"`);
  return `https://ndlsearch.ndl.go.jp/api/sru?operation=searchRetrieve&version=1.2&recordSchema=dcndl_v3&recordPacking=xml&maximumRecords=5&query=${query}`;
}

function unexpectedResponse(detail: string, cause?: unknown): Result<never, FetcherError> {
  return Err(new FetcherError({ type: "unexpectedResponse", source: "NDL", detail }, { cause }));
}

export function parseNdlDigitalResponse(xml: string): Result<NdlDigitalResult, FetcherError> {
  let parsed: SruResponse;
  try {
    parsed = parser.parse(xml, true) as SruResponse;
  } catch (cause) {
    return unexpectedResponse("Invalid SRU XML", cause);
  }

  const response = parsed.searchRetrieveResponse;
  if (response?.diagnostics !== undefined) {
    const message = response.diagnostics.diagnostic?.message;
    return message === "Record does not exist"
      ? Ok({ access: "none", url: "" })
      : unexpectedResponse(`SRU diagnostics: ${message ?? "missing message"}`);
  }

  let best: NdlDigitalResult | undefined;
  let bestRank: number = NDL_DIGITAL_ACCESS_LEVELS.length;
  for (const record of response?.records?.record ?? []) {
    for (const item of record.recordData?.["rdf:RDF"]?.["dcndl:Item"] ?? []) {
      const about = item["@_rdf:about"];
      if (!about?.includes("/R100000039-I")) {
        continue;
      }

      const link = item["rdfs:seeAlso"]?.find((entry) => {
        const resource = entry["@_rdf:resource"];
        return resource !== undefined && DIGITAL_PID_URL.test(resource);
      });
      const url = link?.["@_rdf:resource"];
      if (url === undefined) {
        return unexpectedResponse(`Missing digital PID URL for ${about}`);
      }

      const rights = item["dcterms:accessRights"];
      const rank = NDL_DIGITAL_ACCESS_LEVELS.findIndex((access) => rights?.includes(ACCESS_RIGHTS[access]) === true);
      if (rank === -1) {
        return unexpectedResponse(`Unrecognized accessRights for ${about}: ${rights?.join(", ") ?? "missing"}`);
      }
      if (rank < bestRank) {
        bestRank = rank;
        best = { access: NDL_DIGITAL_ACCESS_LEVELS[rank], url };
      }
    }
  }

  return best === undefined ? unexpectedResponse("No NDL Digital item in SRU response") : Ok(best);
}

export async function fetchNdlDigital(
  book: Book,
  client: Pick<HttpClient, "getSafe">
): Promise<Result<NdlDigitalResult, FetcherError>> {
  const url = buildNdlDigitalSearchUrl(book.isbn_or_asin);
  const result = mapResultErr(
    await client.getSafe<string>(url, "NDL", { responseType: "text", timeoutMs: 90_000 }),
    httpToFetcherError
  );
  return result.ok ? parseNdlDigitalResponse(result.value) : result;
}
