import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { RatioReady, RatioReadyError } from "./index.js";

let calls, answers, server, client;
before(async () => {
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
    const next = answers.shift() ?? [200, { ok: true }];
    if (next === "lost") return req.socket.destroy();
    const [status, answer, headers] = next;
    res.writeHead(status, headers).end(typeof answer === "object" ? JSON.stringify(answer) : answer);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  client = new RatioReady({ apiKey: "pk_test", baseUrl: `http://127.0.0.1:${server.address().port}`, timeout: 2000 });
});
after(() => server.close());
beforeEach(() => {
  calls = [];
  answers = [];
});

const images = [{ content: Buffer.from("one"), name: "a.jpg" }, { content: Buffer.from("two"), name: "b.jpg" }];

test("start() sends every image and the options", async () => {
  answers = [[200, { batchId: "b1", status: "processing" }]];
  assert.equal((await client.start("wallart", images, { userSetId: "ums_1" })).batchId, "b1");
  const [{ url, headers, body }] = calls;
  assert.equal(url, "/v1/batch/wallart");
  assert.equal(headers.authorization, "Bearer pk_test");
  assert.match(headers["content-type"], /^multipart\/form-data; boundary=/);
  assert.equal(body.match(/name="images"; filename="[ab]\.jpg"/g).length, 2);
  assert.match(body, /name="payload"\r\n\r\n\{"userSetId":"ums_1"\}/);
});

test("a job that costs credits is not started twice, but a full queue is waited for", async () => {
  answers = ["lost"];
  await assert.rejects(client.start("poster", images), { code: "no_answer" });
  assert.equal(calls.length, 1);
  answers = [[429, { error: "Queue full", code: "QUEUE_BUSY" }], [200, { batchId: "b1" }]];
  assert.equal((await client.start("poster", images)).batchId, "b1");
});

test("an empty or oversized batch is refused before it is sent", async () => {
  assert.throws(() => client.start("poster", []), RangeError);
  assert.throws(() => client.start("poster", Array(51).fill(images[0])), RangeError);
  assert.equal(calls.length, 0);
});

test("wait() reports progress and returns the finished batch", async () => {
  answers = [[200, { status: "processing", completed: 1 }], [200, { status: "completed", completed: 2, failed: 0 }]];
  const seen = [];
  const batch = await client.wait("b1", { interval: 1, onProgress: (b) => seen.push(b.completed) });
  assert.equal(batch.status, "completed");
  assert.deepEqual(seen, [1, 2]);
  answers = [[200, { status: "failed" }]];
  await assert.rejects(client.wait("b1"), (e) => e instanceof RatioReadyError && e.code === "batch_failed");
  answers = [[200, { status: "processing" }]];
  await assert.rejects(client.wait("b1", { interval: 50, maxWait: 10 }), { code: "still_running" });
});

test("download() follows the storage link without giving it the key", async () => {
  let seen;
  const storage = createServer((req, res) => {
    seen = req.headers;
    res.end("PK-zip");
  }).listen(0, "127.0.0.1");
  await once(storage, "listening");
  answers = [[302, "", { location: `http://127.0.0.1:${storage.address().port}/b1.zip` }]];
  assert.equal(await (await client.download("b1")).text(), "PK-zip");
  assert.equal(seen.authorization, undefined);
  storage.close();
  storage.closeAllConnections?.();
});

test("file() asks for one file", async () => {
  answers = [[200, "jpg"]];
  assert.equal(await (await client.file("b1", "print", { i: 0 })).text(), "jpg");
  assert.equal(calls[0].url, "/v1/batch/b1/file?type=print&i=0");
});

test("a long Retry-After is thrown, not waited for", async () => {
  answers = [[429, {}, { "retry-after": "1800" }]];
  await assert.rejects(client.get("/v1/me"), { status: 429, retryAfter: 1800 });
  assert.equal(calls.length, 1);
});
