type ApiErrorResponse = {
  readonly error: string;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Request failed: ${status} ${code}`);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string";
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);

  if (init?.body !== undefined && init.body !== null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers
  });

  if (!response.ok) {
    const payload: unknown = await response.json();
    if (!isApiErrorResponse(payload)) {
      throw new Error(`Request failed with an invalid error response: ${response.status}`);
    }

    throw new ApiRequestError(response.status, payload.error);
  }

  return response;
}

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await request(path, init);
  const payload: unknown = await response.json();
  return payload as T;
}

export async function requestNoContent(path: string, init?: RequestInit): Promise<void> {
  const response = await request(path, init);
  if (response.status !== 204) {
    throw new Error(`Expected status 204, received ${response.status}`);
  }
}
