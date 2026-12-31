import { deepEqual } from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import setUpNDJSONListener from "#cli/listeners/ndjson.mjs";

describe("[U] cli/listeners/ndjson", () => {
  it("reports each step, including the last one, once", () => {
    const lEmitter = new EventEmitter();
    const lStream = new PassThrough();
    let lOutput = "";
    lStream.on("data", (pChunk) => {
      lOutput += pChunk;
    });

    setUpNDJSONListener(lEmitter, undefined, lStream);
    lEmitter.emit("progress", "first");
    lEmitter.emit("progress", "last");
    lEmitter.emit("end");
    lEmitter.emit("end");

    deepEqual(
      lOutput
        .trim()
        .split("\n")
        .map((pLine) => JSON.parse(pLine).message),
      ["startup: nodejs loading", "first", "last"],
    );
  });
});
