import { afterEach, describe, expect, it, vi } from "vitest";

import { createLearningPath } from "@/features/learning-path/api/create-learning-path";
import { deleteLearningPath } from "@/features/learning-path/api/delete-learning-path";
import { fetchLearningPath } from "@/features/learning-path/api/fetch-learning-path";
import { fetchLearningPathPlanners } from "@/features/learning-path/api/fetch-learning-path-planners";
import { fetchLearningPaths } from "@/features/learning-path/api/fetch-learning-paths";
import { stubFetch } from "@/testing/fetch-mock";

describe("learning-path requests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gets the planners endpoint without a body", async () => {
    const fetchMock = stubFetch();

    await fetchLearningPathPlanners();

    const request = new Request(
      new URL(fetchMock.mock.calls[0]?.[0] as string, "http://localhost"),
      fetchMock.mock.calls[0]?.[1]
    );
    expect(request.url).toBe("http://localhost/api/learning-paths/planners");
    expect(request.method).toBe("GET");
    expect(request.body).toBeNull();
  });

  it("gets a learning path by its encoded id without a body", async () => {
    const fetchMock = stubFetch();

    await fetchLearningPath("path/with space?");

    const request = new Request(
      new URL(fetchMock.mock.calls[0]?.[0] as string, "http://localhost"),
      fetchMock.mock.calls[0]?.[1]
    );
    expect(request.url).toBe("http://localhost/api/learning-paths/path%2Fwith%20space%3F");
    expect(request.method).toBe("GET");
    expect(request.body).toBeNull();
  });

  it("gets the learning path list without a body", async () => {
    const fetchMock = stubFetch();

    await fetchLearningPaths();

    const request = new Request(
      new URL(fetchMock.mock.calls[0]?.[0] as string, "http://localhost"),
      fetchMock.mock.calls[0]?.[1]
    );
    expect(request.url).toBe("http://localhost/api/learning-paths");
    expect(request.method).toBe("GET");
    expect(request.body).toBeNull();
  });

  it("deletes a learning path by its encoded id without a body", async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await deleteLearningPath("path/with space?");

    const request = new Request(
      new URL(fetchMock.mock.calls[0]?.[0] as string, "http://localhost"),
      fetchMock.mock.calls[0]?.[1]
    );
    expect(request.url).toBe("http://localhost/api/learning-paths/path%2Fwith%20space%3F");
    expect(request.method).toBe("DELETE");
    expect(request.body).toBeNull();
  });

  it("requests a learning path with the topic and selected planner", async () => {
    const fetchMock = stubFetch();

    await createLearningPath("測度論的確率論を勉強したい", "anthropic");

    const request = new Request(
      new URL(fetchMock.mock.calls[0]?.[0] as string, "http://localhost"),
      fetchMock.mock.calls[0]?.[1]
    );
    expect(request.url).toBe("http://localhost/api/learning-paths");
    expect(request.method).toBe("POST");
    expect(await request.json()).toEqual({
      topic: "測度論的確率論を勉強したい",
      planner: "anthropic"
    });
  });
});
