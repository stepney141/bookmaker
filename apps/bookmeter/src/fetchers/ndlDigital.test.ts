import { describe, expect, it } from "vitest";

import { Ok } from "../libs/lib";

import { buildNdlDigitalSearchUrl, parseNdlDigitalResponse } from "./ndlDigital";

// 実 API の応答から判定に関係しないメタデータと大半の所蔵館を除いたもの。
const soshin = `<searchRetrieveResponse xmlns="http://www.loc.gov/zing/srw/">
  <records>
    <record>
      <recordSchema>info:srw/schema/1/dc-v1.1</recordSchema>
      <recordPacking>xml</recordPacking>
      <recordData>
        <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:foaf="http://xmlns.com/foaf/0.1/" xmlns:owl="http://www.w3.org/2002/07/owl#">
          <dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000001-I01111009510231548#item">
            <dcndl:holdingAgent>
              <foaf:Agent>
                <foaf:name xml:lang="ja">北海道立図書館</foaf:name>
                <dcterms:identifier rdf:datatype="http://ndl.go.jp/dcndl/terms/NDLLibCode">0111</dcterms:identifier>
              </foaf:Agent>
            </dcndl:holdingAgent>
            <rdfs:seeAlso rdf:resource="https://www.library.pref.hokkaido.jp/wo/opc_srh/"/>
            <rdfs:seeAlso rdf:resource="http://id.ndl.go.jp/jpno/92046008"/>
          </dcndl:Item>
          <dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000039-I13176988#item">
            <rdfs:seeAlso rdf:resource="https://dl.ndl.go.jp/pid/13176988"/>
            <rdfs:seeAlso rdf:resource="http://id.ndl.go.jp/digimeta/13176988"/>
            <rdfs:seeAlso rdf:resource="https://doi.org/10.11501/13176988"/>
            <dcterms:accessRights>国立国会図書館内限定公開</dcterms:accessRights>
            <dcterms:accessRights>図書館・個人送信対象</dcterms:accessRights>
          </dcndl:Item>
        </rdf:RDF>
      </recordData>
    </record>
  </records>
</searchRetrieveResponse>`;

const kannai = `<searchRetrieveResponse xmlns="http://www.loc.gov/zing/srw/">
  <records>
    <record>
      <recordSchema>info:srw/schema/1/dc-v1.1</recordSchema>
      <recordPacking>xml</recordPacking>
      <recordData>
        <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:foaf="http://xmlns.com/foaf/0.1/" xmlns:owl="http://www.w3.org/2002/07/owl#">
          <dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000001-I01211001000767561#item">
            <dcndl:holdingAgent>
              <foaf:Agent>
                <foaf:name xml:lang="ja">札幌市中央図書館</foaf:name>
                <dcndl:transcription>さっぽろしちゅうおうとしょかん</dcndl:transcription>
                <dcterms:identifier rdf:datatype="http://ndl.go.jp/dcndl/terms/NDLLibCode">0121</dcterms:identifier>
              </foaf:Agent>
            </dcndl:holdingAgent>
            <rdfs:seeAlso rdf:resource="https://www.library.city.sapporo.jp/licsxp-opac/WOpacMsgNewListToTifTilDetailAction.do?tilcod=1001000767561"/>
          </dcndl:Item>
          <dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000039-I13201587#item">
            <rdfs:seeAlso rdf:resource="https://dl.ndl.go.jp/pid/13201587"/>
            <rdfs:seeAlso rdf:resource="http://id.ndl.go.jp/digimeta/13201587"/>
            <rdfs:seeAlso rdf:resource="https://doi.org/10.11501/13201587"/>
            <dcterms:accessRights>国立国会図書館内限定公開</dcterms:accessRights>
            <dcterms:accessRights>図書館・個人送信対象外</dcterms:accessRights>
          </dcndl:Item>
        </rdf:RDF>
      </recordData>
    </record>
  </records>
</searchRetrieveResponse>`;

const digitalItem = (
  pid: string,
  rights: string,
  links = `<rdfs:seeAlso rdf:resource="https://dl.ndl.go.jp/pid/${pid}"/>`
): string => `
  <dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000039-I${pid}#item">
    ${links}
    <dcterms:accessRights>${rights}</dcterms:accessRights>
  </dcndl:Item>`;

const response = (records: readonly string[]): string => `
  <searchRetrieveResponse><records>${records
    .map((items) => `<record><recordData><rdf:RDF>${items}</rdf:RDF></recordData></record>`)
    .join("")}</records></searchRetrieveResponse>`;

const diagnostics = (message: string): string => `<searchRetrieveResponse xmlns="http://www.loc.gov/zing/srw/">
  <diagnostics>
    <diagnostic xmlns="http://www.loc.gov/zing/srw/diagnostic/">
      <uri>info:srw/diagnostic/1/1</uri>
      <details>An error occurred</details>
      <message>${message}</message>
    </diagnostic>
  </diagnostics>
</searchRetrieveResponse>`;

describe("buildNdlDigitalSearchUrl", () => {
  it("requests ISBN equality from the two digital providers with access-rights metadata", () => {
    const url = new URL(buildNdlDigitalSearchUrl("4120021211"));

    expect(`${url.origin}${url.pathname}`).toBe("https://ndlsearch.ndl.go.jp/api/sru");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      operation: "searchRetrieve",
      version: "1.2",
      recordSchema: "dcndl_v3",
      recordPacking: "xml",
      maximumRecords: "5",
      query: 'isbn="4120021211" AND dpid any "ndl-dl ndl-dl-online"'
    });
  });
});

describe("parseNdlDigitalResponse", () => {
  it.each([
    { xml: soshin, access: "soshin", url: "https://dl.ndl.go.jp/pid/13176988" },
    { xml: kannai, access: "kannai", url: "https://dl.ndl.go.jp/pid/13201587" },
    {
      xml: response([digitalItem("1234", "インターネット公開")]),
      access: "internet",
      url: "https://dl.ndl.go.jp/pid/1234"
    },
    { xml: diagnostics("Record does not exist"), access: "none", url: "" }
  ])("reports $access and its URL", ({ xml, access, url }) => {
    expect(parseNdlDigitalResponse(xml)).toEqual(Ok({ access, url }));
  });

  it("chooses the widest access across records and the first item at that level", () => {
    const xml = response([
      digitalItem("11", "国立国会図書館内限定公開") + digitalItem("22", "図書館・個人送信対象"),
      digitalItem("33", "インターネット公開") + digitalItem("44", "インターネット公開")
    ]);

    expect(parseNdlDigitalResponse(xml)).toEqual(Ok({ access: "internet", url: "https://dl.ndl.go.jp/pid/33" }));
  });

  it.each([
    { name: "unknown access label", xml: response([digitalItem("1234", "図書館・個人送信対象外")]) },
    { name: "missing digital URL", xml: response([digitalItem("1234", "インターネット公開", "")]) },
    {
      name: "only a library holding",
      xml: response([`<dcndl:Item rdf:about="https://ndlsearch.ndl.go.jp/books/R100000001-I1234#item"/>`])
    },
    { name: "failed query", xml: diagnostics("illegal query syntax") },
    { name: "malformed XML", xml: soshin.replace("</searchRetrieveResponse>", "") }
  ])("returns an unexpected response error rather than none for $name", ({ xml }) => {
    expect(parseNdlDigitalResponse(xml)).toMatchObject({
      ok: false,
      err: { context: { type: "unexpectedResponse", source: "NDL" } }
    });
  });
});
