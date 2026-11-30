import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiRequestError, requestJson, requestNoContent } from "@/lib/api-client";
import { getHeaders, stubFetch } from "@/testing/fetch-mock";

describe("API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sets a JSON content type when the request has a body", async () => {
    const fetchMock = stubFetch();

    await requestJson<null>("/api/example", {
      method: "POST",
      body: JSON.stringify({ topic: "圏論" })
    });

    expect(getHeaders(fetchMock.mock.calls[0]?.[1]).get("Content-Type")).toBe("application/json");
  });

  it.each([
    { name: "GET", init: undefined },
    { name: "POST", init: { method: "POST" } }
  ])("omits the content type for a bodyless $name request", async ({ init }) => {
    const fetchMock = stubFetch();

    await requestJson<null>("/api/example", init);

    expect(getHeaders(fetchMock.mock.calls[0]?.[1]).has("Content-Type")).toBe(false);
  });

  it("preserves headers supplied by the caller", async () => {
    const fetchMock = stubFetch();

    await requestJson<null>("/api/example", {
      method: "POST",
      headers: {
        "content-type": "application/merge-patch+json",
        Authorization: "Bearer caller-token"
      },
      body: JSON.stringify({ topic: "圏論" })
    });

    const headers = getHeaders(fetchMock.mock.calls[0]?.[1]);
    expect(headers.get("Content-Type")).toBe("application/merge-patch+json");
    expect(headers.get("Authorization")).toBe("Bearer caller-token");
  });

  it("resolves without a value for a 204 response", async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(requestNoContent("/api/example", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("rejects a successful response other than 204 when no content is expected", async () => {
    stubFetch();

    await expect(requestNoContent("/api/example", { method: "DELETE" })).rejects.toBeInstanceOf(Error);
  });

  describe.each([
    { name: "requestJson", request: requestJson<null> },
    { name: "requestNoContent", request: requestNoContent }
  ])("$name errors", ({ request }) => {
    it("rejects with the response status and error code", async () => {
      const fetchMock = stubFetch();
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "learning_path_not_found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" }
        })
      );

      const result = request("/api/example");

      await expect(result).rejects.toBeInstanceOf(ApiRequestError);
      await expect(result).rejects.toMatchObject({ status: 404, code: "learning_path_not_found" });
    });

    it("rejects responses without an error code with a different error type", async () => {
      const fetchMock = stubFetch();
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Unavailable" }), {
          status: 502,
          headers: { "Content-Type": "application/json" }
        })
      );

      const result = request("/api/example");

      await expect(result).rejects.toBeInstanceOf(Error);
      await expect(result).rejects.not.toBeInstanceOf(ApiRequestError);
    });

    it("preserves the JSON parsing error for a non-JSON error response", async () => {
      const fetchMock = stubFetch();
      fetchMock.mockResolvedValueOnce(new Response("Unavailable", { status: 502 }));

      await expect(request("/api/example")).rejects.toBeInstanceOf(SyntaxError);
    });
  });
});
