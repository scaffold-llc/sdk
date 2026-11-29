// @vitest-environment jsdom
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { ScaffoldError, uploadFile } from "../src/index.js";

test("uploadFile in a browser sends the file to its signed URL, reports progress up to the whole of it, and throws a refusal as a ScaffoldError", async () => {
  const received: { type?: string; bytes: number }[] = [];
  // Another origin, as Scaffold is to an app's page, so the browser asks before it sends.
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "PUT", "Access-Control-Allow-Headers": "content-type" };
  const server = createServer((request, response) => {
    if (request.method === "OPTIONS") return response.writeHead(204, cors).end();
    let bytes = 0;
    request.on("data", (chunk: Buffer) => (bytes += chunk.length));
    request.on("end", () => {
      received.push({ type: request.headers["content-type"], bytes });
      const taken = request.url!.includes("taken.png");
      response.writeHead(taken ? 409 : 200, { ...cors, "Content-Type": "application/json" });
      response.end(JSON.stringify(taken ? { error: { type: "conflict", message: "avatars/taken.png holds a file already", request_id: "err_1" } } : { project_id: "prj_1", name: "avatars/ada.png", size_bytes: bytes, content_type: "image/png", stored_at: "2026-11-29T01:00:00Z" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/storage/prj_1/avatars`;
  try {
    const file = new File([new Uint8Array(300_000).fill(7)], "ada.png", { type: "image/png" });
    const progress: { sent: number; total: number }[] = [];
    const stored = await uploadFile(`${base}/ada.png?expires=1&signature=s`, file, { onProgress: (step) => progress.push(step) });

    expect(stored).toMatchObject({ name: "avatars/ada.png", size_bytes: 300_000 });
    expect(received).toEqual([{ type: "image/png", bytes: 300_000 }]);
    expect(progress.at(-1)).toEqual({ sent: 300_000, total: 300_000 });
    expect(progress.every(({ sent, total }, index) => total === 300_000 && sent >= (progress[index - 1]?.sent ?? 0))).toBe(true);

    const refused = await uploadFile(`${base}/taken.png?expires=1&signature=s`, file, { onProgress: () => {} }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ScaffoldError);
    expect(refused).toMatchObject({ status: 409, type: "conflict", requestId: "err_1" });
  } finally {
    server.close();
  }
});
