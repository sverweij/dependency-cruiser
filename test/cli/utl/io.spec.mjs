import { ReadStream } from "node:fs";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { deepEqual, notDeepStrictEqual, equal, ok } from "node:assert/strict";
import { getInStream, write } from "#cli/utl/io.mjs";

describe("[U] cli/utl/io", () => {
  const OUTFILE = fileURLToPath(
    new URL("__fixtures__/empty.json", import.meta.url),
  );

  it("getInStream(OUTFILE) yields a readable stream", () => {
    equal(getInStream(OUTFILE) instanceof Readable, true);
  });
  it("getInStream(OUTFILE) yields a readable file stream", () => {
    equal(getInStream(OUTFILE) instanceof ReadStream, true);
  });
  it("getInStream(OUTFILE) does not yield stdin", () => {
    notDeepStrictEqual(getInStream(OUTFILE), process.stdin);
  });
  it("getInStream('-') is a readable stream", () => {
    equal(getInStream("-") instanceof Readable, true);
  });
  it("getInStream('-') yields stdin", () => {
    deepEqual(getInStream("-"), process.stdin);
  });
  it("getInStream('-') does not yield a file stream", () => {
    equal(getInStream("-") instanceof ReadStream, false);
  });

  describe("write preserves UTF-8 bytes", () => {
    [
      ["empty text", ""],
      ["ASCII across multiple chunks", "a".repeat(1_025)],
      ["multibyte BMP text", "é".repeat(511) + "漢b"],
      [
        "a supplementary character before the boundary",
        "a".repeat(510) + "\u{1F600}b",
      ],
      [
        "a supplementary character across the boundary",
        "a".repeat(511) + "\u{1F600}b",
      ],
      [
        "a supplementary character after the boundary",
        "a".repeat(512) + "\u{1F600}b",
      ],
      [
        "supplementary characters across successive boundaries",
        "a".repeat(511) + "\u{1F600}" + "b".repeat(510) + "\u{1F4BB}",
      ],
      [
        "adjacent supplementary characters",
        "a".repeat(511) + "\u{1F600}\u{1F9EA}\u{1F4BB}",
      ],
      ["unpaired surrogates", "\uD800" + "a".repeat(511) + "\uDC00"],
    ].forEach(([pDescription, pContent]) => {
      it(`writes ${pDescription} unchanged to stdout`, () => {
        const lOriginalStdoutWrite = process.stdout.write;
        const lChunks = [];

        process.stdout.write = (pChunk, pEncoding) => {
          lChunks.push(Buffer.from(pChunk, pEncoding));
          return true;
        };
        try {
          write("-", pContent);
        } finally {
          process.stdout.write = lOriginalStdoutWrite;
        }

        deepEqual(Buffer.concat(lChunks), Buffer.from(pContent, "utf8"));
        ok(lChunks.every((pChunk) => pChunk.length <= 512));
      });
    });
  });
});
