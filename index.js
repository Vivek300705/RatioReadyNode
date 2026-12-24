import { setTimeout as sleep } from "node:timers/promises";

const MAX_WAIT_MS = 60_000;
const WORKING = new Set(["queued", "pending", "processing"]);

export class RatioReadyError extends Error {
  constructor(message, { status, code, body, retryAfter, cause } = {}) {
    super(message, { cause });
    this.name = "RatioReadyError";
    this.status = status; // undefined when there was no answer
    this.code = code;
    this.body = body; // the whole error answer
    this.retryAfter = retryAfter; // seconds
  }
}

const segment = (name, value) => {
  const text = String(value ?? "");
  if (!text || text === "." || text === "..") throw new TypeError(`"${name}" is missing or not usable in a path`);
  return encodeURIComponent(text);
};

export class RatioReady {
  #apiKey;
  #options;

  constructor({ apiKey, ...options } = {}) {
    if (!apiKey) throw new TypeError("RatioReady needs an apiKey");
    this.#apiKey = apiKey;
    this.#options = { baseUrl: "https://api.ratioready.com", timeout: 60_000, maxRetries: 3, ...options };
  }

  get(path, options) {
    return this.#json("GET", path, options);
  }
  post(path, options) {
    return this.#json("POST", path, options);
  }
  put(path, options) {
    return this.#json("PUT", path, options);
  }
  patch(path, options) {
    return this.#json("PATCH", path, options);
  }
  delete(path, options) {
    return this.#json("DELETE", path, options);
  }

  /** Starts a "wallart", "poster", "clipart" or "upscale" job for 1 to 50 images. */
  start(kind, images, payload) {
    if (!(images.length >= 1 && images.length <= 50)) throw new RangeError("Ratio Ready takes 1 to 50 images per batch");
    const body = new FormData();
    for (const { content, name } of images) body.append("images", content instanceof Blob ? content : new Blob([content]), name);
    if (payload) body.append("payload", JSON.stringify(payload));
    return this.#json("POST", "/v1/batch/{kind}", { params: { kind }, body });
  }

  /** Waits until a batch has finished. Check `failed` on the result: single images can fail. */
  async wait(batchId, { interval = 2500, maxWait = 30 * 60_000, onProgress } = {}) {
    const giveUp = Date.now() + maxWait;
    for (;;) {
      const batch = await this.#json("GET", "/v1/batch/{batchId}", { params: { batchId } });
      onProgress?.(batch);
      if (batch.status === "failed") throw new RatioReadyError(`Batch ${batchId} failed`, { code: "batch_failed", body: batch });
      if (!WORKING.has(batch.status)) return batch;
      if (Date.now() + interval > giveUp) throw new RatioReadyError(`Batch ${batchId} is still going`, { code: "still_running", body: batch });
      await sleep(interval);
    }
  }

  /** The whole batch as a ZIP. Kept for 1 hour. */
  async download(batchId) {
    return (await this.#request("GET", "/v1/batch/{batchId}/download", { params: { batchId } })).blob();
  }

  /** One file: type "print", "preview", "mockup", "video" or "listing". */
  async file(batchId, type, query) {
    return (await this.#request("GET", "/v1/batch/{batchId}/file", { params: { batchId }, query: { type, ...query } })).blob();
  }

  async #json(method, path, options) {
    const response = await this.#request(method, path, options);
    const text = await response.text();
    try {
      return text ? JSON.parse(text) : undefined;
    } catch (cause) {
      throw new RatioReadyError("Ratio Ready answered with something that is not JSON", { status: response.status, code: "not_json", body: text, cause });
    }
  }

  async #request(method, path, { params, query = {}, body } = {}) {
    const url = new URL(this.#options.baseUrl + path.replace(/\{(\w+)\}/g, (_, name) => segment(name, params?.[name])));
    for (const [name, value] of Object.entries(query)) if (value != null) url.searchParams.set(name, value);
    const headers = { authorization: `Bearer ${this.#apiKey}`, accept: "application/json, */*" };
    if (body !== undefined && !(body instanceof FormData)) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(body);
    }
    const repeatable = method === "GET";

    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#once(url, { method, headers, body });
      } catch (error) {
        const { status } = error;
        // A 429 was turned away before anything happened. After a lost answer or a 5xx, only a GET (a repeated job would cost credits again) is safe to send again.
        const retryable = status === 429 || (repeatable && (!status || status >= 500));
        const backoff = Math.min(30_000, 500 * 2 ** attempt) * (0.5 + Math.random() / 2);
        const wait = Math.max(backoff, (error.retryAfter ?? 0) * 1000);
        if (!retryable || attempt >= this.#options.maxRetries || wait > MAX_WAIT_MS) throw error;
        await sleep(wait);
      }
    }
  }

  async #once(url, init) {
    let response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(this.#options.timeout) });
      // Read here, so an answer that breaks off counts as lost.
      const content = await response.arrayBuffer();
      response = new Response(content.byteLength ? content : null, response);
    } catch (cause) {
      throw new RatioReadyError(`No answer from Ratio Ready: ${cause.message}`, { code: "no_answer", cause });
    }
    if (response.ok) return response;
    const body = await response.json().catch(() => undefined);
    const nested = typeof body?.error === "object" && body.error ? body.error : { message: body?.message ?? body?.error, code: body?.code };
    const { message, code } = nested;
    throw new RatioReadyError(message ?? `Ratio Ready answered ${response.status}`, {
      status: response.status,
      code,
      body,
      retryAfter: Number(response.headers.get("retry-after")) || undefined,
    });
  }
}
