import { ReadStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { deepEqual, notDeepStrictEqual, equal } from "node:assert/strict";
import { getInStream } from "#cli/utl/io.mjs";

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
      it(`writes ${pDescription} unchanged to stdout and files`, () => {
        const lTempDirectory = mkdtempSync(
          join(tmpdir(), "dependency-cruiser-io-"),
        );
        const lOutputFile = join(lTempDirectory, "report.txt");
        const lExpected = Buffer.from(pContent, "utf8");

        try {
          const lResult = spawnSync(
            process.execPath,
            [
              "--input-type=module",
              "--eval",
              `import { readFileSync } from "node:fs";
               import { write } from ${JSON.stringify(new URL("../../../src/cli/utl/io.mjs", import.meta.url).href)};
               const lContent = JSON.parse(readFileSync(0, "utf8"));
               write(process.argv[1], lContent);
               write("-", lContent);`,
              lOutputFile,
            ],
            { input: JSON.stringify(pContent) },
          );

          equal(lResult.status, 0, lResult.stderr.toString());
          deepEqual(readFileSync(lOutputFile), lExpected);
          deepEqual(lResult.stdout, lExpected);
        } finally {
          rmSync(lTempDirectory, { recursive: true, force: true });
        }
      });
    });
  });
});
