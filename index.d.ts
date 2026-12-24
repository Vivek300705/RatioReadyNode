export interface CallOptions {
  /** Fills the {names} in the path. */
  params?: Record<string, string | number>;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
}

export interface Image {
  content: Blob | Uint8Array<ArrayBuffer>;
  name: string;
}

export interface Batch {
  batchId: string;
  status: string;
  total?: number;
  completed?: number;
  failed?: number;
  downloadUrl?: string;
  [field: string]: any;
}

export class RatioReadyError extends Error {
  /** HTTP status. Undefined when there was no answer. */
  status?: number;
  code?: string;
  /** The whole error answer. */
  body?: any;
  /** Seconds. */
  retryAfter?: number;
}

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Milliseconds for one try. */
  timeout?: number;
  maxRetries?: number;
}

export class RatioReady {
  constructor(options: ClientOptions);
  get<T = any>(path: string, options?: CallOptions): Promise<T>;
  post<T = any>(path: string, options?: CallOptions): Promise<T>;
  put<T = any>(path: string, options?: CallOptions): Promise<T>;
  patch<T = any>(path: string, options?: CallOptions): Promise<T>;
  delete<T = any>(path: string, options?: CallOptions): Promise<T>;
  /** Starts a job for 1 to 50 images. It costs credits, so a lost answer is never sent again. */
  start(kind: "wallart" | "poster" | "clipart" | "upscale", images: Image[], payload?: { userSetId?: string; [option: string]: unknown }): Promise<Batch>;
  /** Waits until a batch has finished. Check `failed` on the result: single images can fail. */
  wait(
    batchId: string,
    options?: {
      /** Milliseconds between checks. Default 2500. */
      interval?: number;
      /** Milliseconds before giving up with code "still_running". Default 30 minutes. */
      maxWait?: number;
      onProgress?: (batch: Batch) => void;
    },
  ): Promise<Batch>;
  /** The whole batch as a ZIP. Kept for 1 hour. */
  download(batchId: string): Promise<Blob>;
  file(batchId: string, type: "print" | "preview" | "mockup" | "video" | "listing", query?: CallOptions["query"]): Promise<Blob>;
}
