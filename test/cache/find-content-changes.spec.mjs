import { deepEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import findContentChanges from "#cache/find-content-changes.mjs";

describe("[U] cache/find-content-changes - cached vs new", () => {
  it("returns files not in directory but in cache as 'ignored' when they're not interesting for diffing", () => {
    deepEqual(
      findContentChanges(
        ".",
        {
          modules: [
            {
              source: "consolidated",
              consolidated: true,
            },
            {
              source: "path",
              coreModule: true,
            },
            {
              source: "could-not-resolve.js",
              couldNotResolve: true,
            },
            {
              source: "node_modules/matches-do-not/follow.js",
              matchesDoNotFollow: true,
            },
          ],
        },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/empty-folder",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "consolidated",
          type: "ignored",
        },
        {
          name: "path",
          type: "ignored",
        },
        {
          name: "could-not-resolve.js",
          type: "ignored",
        },
        {
          name: "node_modules/matches-do-not/follow.js",
          type: "ignored",
        },
      ],
    );
  });

  it("returns files not in directory but in cache as 'deleted'", () => {
    deepEqual(
      findContentChanges(
        ".",
        { modules: [{ source: "only-in-cache-ends-up-as-deleted.js" }] },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/empty-folder",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "only-in-cache-ends-up-as-deleted.js",
          type: "deleted",
        },
      ],
    );
  });

  it("returns files that have been earmarked as not followable as 'ignored'", () => {
    deepEqual(
      findContentChanges(
        ".",
        {
          modules: [
            {
              source: "not-in-content-changes-as-extension.weird",
              followable: false,
            },
          ],
        },
        {
          baseDir:
            "test/cache/__mocks__/find-content-changes/folder-with-unfollowable-extensions",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "not-in-content-changes-as-extension.weird",
          type: "ignored",
        },
      ],
    );
  });

  it("returns files both in directory and in cache that are different as 'modified'", () => {
    deepEqual(
      findContentChanges(
        ".",
        {
          modules: [
            {
              source: "in-folder-as-well-different-checksum.js",
              checksum: "completely-different-checksum",
            },
            {
              source: "in-folder-as-well-no-checksum.js",
            },
          ],
        },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/both-modified",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "in-folder-as-well-different-checksum.js",
          type: "modified",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
        {
          name: "in-folder-as-well-no-checksum.js",
          type: "modified",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
      ],
    );
  });

  it("returns files both in directory and in cache that are the same as 'unmodified'", () => {
    deepEqual(
      findContentChanges(
        ".",
        {
          modules: [
            {
              source: "in-folder-as-well-unmodified.js",
              checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
            },
          ],
        },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/unmodified",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "in-folder-as-well-unmodified.js",
          type: "unmodified",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
      ],
    );
  });
});

describe("[U] cache/find-content-changes - new vs cached", () => {
  it("returns an empty set when the directory and modules are empty", () => {
    deepEqual(
      findContentChanges(
        ".",
        { modules: [] },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/empty-folder",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [],
    );
  });

  it("returns changes when there's file in the directory and modules is empty (extensions only)", () => {
    deepEqual(
      findContentChanges(
        ".",
        { modules: [] },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/extensions-only",
          exclude: {},
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "interesting-extension.js",
          type: "added",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
      ],
    );
  });

  it("returns changes when there's file in the directory and modules is empty (missing includeOnly filter)", () => {
    deepEqual(
      findContentChanges(
        ".",
        { modules: [] },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/extensions-only",
          exclude: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "interesting-extension.js",
          type: "added",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
      ],
    );
  });

  it("returns changes when there's file in the directory and modules is empty (exclude filter)", () => {
    deepEqual(
      findContentChanges(
        ".",
        { modules: [] },
        {
          baseDir: "test/cache/__mocks__/find-content-changes/exclude-filter",
          exclude: { path: "^excluded-.*" },
          includeOnly: {},
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "interesting-extension.js",
          type: "added",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
      ],
    );
  });

  it("returns changes when there's file in the directory and modules is empty (includeOnly filter)", () => {
    deepEqual(
      findContentChanges(
        ".",
        { modules: [] },
        {
          baseDir:
            "test/cache/__mocks__/find-content-changes/include-only-filter",
          exclude: {},
          includeOnly: { path: "^interesting-.*" },
          extensions: new Set([".js"]),
        },
      ),
      [
        {
          name: "interesting-as-well.js",
          type: "added",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
        {
          name: "interesting-extension.js",
          type: "added",
          checksum: "2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
        },
      ],
    );
  });

  it("excludes files inside cacheFolder while preserving sibling and outside-baseDir behavior", () => {
    const lTempDir = mkdtempSync(join(tmpdir(), "depcruise-fcc-cache-"));
    try {
      mkdirSync(join(lTempDir, ".cache"), { recursive: true });
      mkdirSync(join(lTempDir, ".cache-sibling"), { recursive: true });
      writeFileSync(join(lTempDir, ".cache/cache.json"), "{}");
      writeFileSync(join(lTempDir, ".cache-sibling/data.json"), "{}");
      writeFileSync(join(lTempDir, "app.json"), "{}");

      // Excludes .cache/cache.json when walking from "."
      deepEqual(
        findContentChanges(
          ".",
          { modules: [] },
          {
            baseDir: lTempDir,
            exclude: {},
            includeOnly: {},
            extensions: new Set([".json"]),
            cacheFolder: ".cache",
          },
        ).map((pChange) => pChange.name),
        [".cache-sibling/data.json", "app.json"],
      );

      // Excludes files when walking directly inside cacheFolder
      deepEqual(
        findContentChanges(
          ".cache",
          { modules: [] },
          {
            baseDir: lTempDir,
            exclude: {},
            includeOnly: {},
            extensions: new Set([".json"]),
            cacheFolder: join(lTempDir, ".cache"),
          },
        ),
        [],
      );

      // Does not exclude everything when cacheFolder equals baseDir, "..", or is outside baseDir
      for (const lIgnoredCacheFolder of [".", "..", "../outside-cache"]) {
        deepEqual(
          findContentChanges(
            ".",
            { modules: [] },
            {
              baseDir: lTempDir,
              exclude: {},
              includeOnly: {},
              extensions: new Set([".json"]),
              cacheFolder: lIgnoredCacheFolder,
            },
          ).map((pChange) => pChange.name),
          [".cache/cache.json", ".cache-sibling/data.json", "app.json"],
        );
      }
    } finally {
      rmSync(lTempDir, { recursive: true, force: true });
    }
  });
});
