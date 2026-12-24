# Ratio Ready for Node (unofficial sample)

A typed Node client for the [Ratio Ready](https://ratioready.com/api) API: upload images, wait, download the listing files. One file, no dependencies, Node 18 or later. Built from the public docs by Vivek Kumar Sulaniya. Not affiliated with Ratio Ready.

```
npm install github:Vivek300705/RatioReadyNode
```

```js
import { readFile, writeFile } from "node:fs/promises";
import { RatioReady } from "ratioready-node";

const ratio = new RatioReady({ apiKey: process.env.RATIOREADY_API_KEY });

const images = [{ content: await readFile("sunset.jpg"), name: "sunset.jpg" }];
const { batchId } = await ratio.start("wallart", images, { userSetId: "ums_abc12345" });

const batch = await ratio.wait(batchId, { onProgress: (b) => console.log(b.completed, "of", b.total) });
if (batch.failed) console.log(batch.failed, "images failed");

const zip = await ratio.download(batchId);
await writeFile("sunset-listing.zip", Buffer.from(await zip.arrayBuffer()));
```

## What it handles for you

- **Credits are safe.** A job is never started twice. If the answer to `start()` is lost, it throws with code `no_answer`, so you can look at `get("/v1/me/history")` first.
- **A full queue.** A 429 means nothing was started, so it is retried after a pause, up to 3 times.
- **Waiting.** `wait()` checks every 2.5 seconds, reports progress and gives up after 30 minutes unless you say otherwise.
- **Downloads.** `download()` returns the whole ZIP and `file()` one print, preview, mockup, video or listing. Your key is not passed on to the storage link.
- **Everything else.** `get()` and `post()` reach the other endpoints, such as `/v1/dpi` or `/v1/pricing/costs`.

This is built from the public API page. The full reference is behind a login I have not used, so some option names may be missing from the types.

## Tests

`npm test` runs against a local stand-in server, so it needs no key. It has not been run against a real Ratio Ready account yet.
