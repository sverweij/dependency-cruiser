import { deepEqual, equal } from "node:assert/strict";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { normalizeCruiseOptions } from "#main/options/normalize.mjs";
import p2p from "#utl/path-to-posix.mjs";
import gatherInitialSources from "#extract/gather-initial-sources.mjs";

// make the import pathToPosix the correct function profile
// (1 parameter exactly) for use in map
function pathToPosix(pPath) {
  return p2p(pPath);
}

const EMPTYOPTIONS = normalizeCruiseOptions({});

describe("[I] extract/gatherInitialSources", () => {
  it("one file stays one file", () => {
    deepEqual(
      gatherInitialSources(
        ["test/extract/__mocks__/cjs/root_one.js"],
        EMPTYOPTIONS,
      ).map(pathToPosix),
      ["test/extract/__mocks__/cjs/root_one.js"],
    );
  });

  it("two files from different folders", () => {
    deepEqual(
      gatherInitialSources(
        [
          "test/extract/__mocks__/cjs/root_one.js",
          "test/extract/__mocks__/ts/index.ts",
        ],
        EMPTYOPTIONS,
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/cjs/root_one.js",
        "test/extract/__mocks__/ts/index.ts",
      ],
    );
  });

  it("expands the scannable files in a folder", () => {
    deepEqual(
      gatherInitialSources(["test/extract/__mocks__/ts"], EMPTYOPTIONS).map(
        pathToPosix,
      ),
      [
        "test/extract/__mocks__/ts/index.ts",
        "test/extract/__mocks__/ts/javascriptThing.js",
        "test/extract/__mocks__/ts/sub/index.ts",
        "test/extract/__mocks__/ts/sub/kaching.ts",
        "test/extract/__mocks__/ts/sub/willBeReExported.ts",
      ],
    );
  });

  it("expands and concats the scannable files in two folders", () => {
    deepEqual(
      gatherInitialSources(
        ["test/extract/__mocks__/ts", "test/extract/__mocks__/coffee"],
        EMPTYOPTIONS,
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/coffee/index.coffee",
        "test/extract/__mocks__/coffee/javascriptThing.js",
        "test/extract/__mocks__/coffee/sub/index.coffee",
        "test/extract/__mocks__/coffee/sub/kaching.litcoffee",
        "test/extract/__mocks__/coffee/sub/willBeReExported.coffee.md",
        "test/extract/__mocks__/ts/index.ts",
        "test/extract/__mocks__/ts/javascriptThing.js",
        "test/extract/__mocks__/ts/sub/index.ts",
        "test/extract/__mocks__/ts/sub/kaching.ts",
        "test/extract/__mocks__/ts/sub/willBeReExported.ts",
      ],
    );
  });

  it("expands and concats the scannable files in two folders + a separate file", () => {
    deepEqual(
      gatherInitialSources(
        [
          "test/extract/__mocks__/ts",
          "test/extract/__mocks__/es6/imports-and-exports.js",
          "test/extract/__mocks__/coffee",
        ],
        EMPTYOPTIONS,
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/coffee/index.coffee",
        "test/extract/__mocks__/coffee/javascriptThing.js",
        "test/extract/__mocks__/coffee/sub/index.coffee",
        "test/extract/__mocks__/coffee/sub/kaching.litcoffee",
        "test/extract/__mocks__/coffee/sub/willBeReExported.coffee.md",
        "test/extract/__mocks__/es6/imports-and-exports.js",
        "test/extract/__mocks__/ts/index.ts",
        "test/extract/__mocks__/ts/javascriptThing.js",
        "test/extract/__mocks__/ts/sub/index.ts",
        "test/extract/__mocks__/ts/sub/kaching.ts",
        "test/extract/__mocks__/ts/sub/willBeReExported.ts",
      ],
    );
  });

  it("filters the 'excluded' pattern from the collection", () => {
    deepEqual(
      gatherInitialSources(
        [
          "test/extract/__mocks__/ts",
          "test/extract/__mocks__/es6/imports-and-exports.js",
          "test/extract/__mocks__/coffee",
        ],
        { exclude: { path: "dex" } },
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/coffee/javascriptThing.js",
        "test/extract/__mocks__/coffee/sub/kaching.litcoffee",
        "test/extract/__mocks__/coffee/sub/willBeReExported.coffee.md",
        "test/extract/__mocks__/es6/imports-and-exports.js",
        "test/extract/__mocks__/ts/javascriptThing.js",
        "test/extract/__mocks__/ts/sub/kaching.ts",
        "test/extract/__mocks__/ts/sub/willBeReExported.ts",
      ],
    );
  });

  it("filters the 'excluded' pattern from the collection - regexp", () => {
    deepEqual(
      gatherInitialSources(["test/extract/__mocks__/ts"], {
        exclude: { path: "^[a-z]+$" },
      }).map(pathToPosix),
      [
        "test/extract/__mocks__/ts/index.ts",
        "test/extract/__mocks__/ts/javascriptThing.js",
        "test/extract/__mocks__/ts/sub/index.ts",
        "test/extract/__mocks__/ts/sub/kaching.ts",
        "test/extract/__mocks__/ts/sub/willBeReExported.ts",
      ],
    );
  });

  it("expands glob patterns (**/*.js)", () => {
    deepEqual(
      gatherInitialSources(
        ["test/extract/__mocks__/gather-globbing/packages/**/*.js"],
        EMPTYOPTIONS,
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/gather-globbing/packages/baldr/spec/bow.spec.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/spec/index.spec.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/bow.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/index.js",
        "test/extract/__mocks__/gather-globbing/packages/freyja/index.js",
        "test/extract/__mocks__/gather-globbing/packages/loki/script/hots.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.spec.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly/index.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly/nested.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/test/index.spec.js",
      ],
    );
  });

  it("expands glob patterns (**/src/**/*.js)", () => {
    deepEqual(
      gatherInitialSources(
        ["test/extract/__mocks__/gather-globbing/**/src/**/*.js"],
        EMPTYOPTIONS,
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/bow.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/index.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.spec.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly/index.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly/nested.js",
      ],
    );
  });

  it("filters out the stuff in the exclude pattern", () => {
    deepEqual(
      gatherInitialSources(["test/extract/__mocks__/gather-globbing/**/src"], {
        exclude: { path: "/deep/ly/" },
      }).map(pathToPosix),
      [
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/bow.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/index.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/typo.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/fake/nothing.to.see.here.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/index.spec.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/index.ts",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.spec.js",
      ],
    );
  });

  it("filters out the stuff in the doNotFollow pattern", () => {
    deepEqual(
      gatherInitialSources(["test/extract/__mocks__/gather-globbing/**/src"], {
        doNotFollow: { path: "/deep/ly/" },
      }).map(pathToPosix),
      [
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/bow.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/index.js",
        "test/extract/__mocks__/gather-globbing/packages/baldr/src/typo.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/fake/nothing.to.see.here.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/index.spec.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/index.ts",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.js",
        "test/extract/__mocks__/gather-globbing/packages/odin/src/deep/ly.spec.js",
      ],
    );
  });

  it("only gathers stuff in the includeOnly pattern", () => {
    deepEqual(
      gatherInitialSources(
        ["test/extract/__mocks__/gather-globbing/packages"],
        {
          includeOnly: { path: "/loki/" },
        },
      ).map(pathToPosix),
      [
        "test/extract/__mocks__/gather-globbing/packages/loki/index.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/script/hots.js",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/fake/nothing.to.see.here.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/index.spec.ts",
        "test/extract/__mocks__/gather-globbing/packages/loki/src/index.ts",
      ],
    );
  });

  it("also gathers files with extensions in the extra extensions to scan array", () => {
    deepEqual(
      gatherInitialSources(["test/extract/__mocks__/extra-extensions"], {
        extraExtensionsToScan: [".ratm", ".yolo"],
      }).map(pathToPosix),
      [
        "test/extract/__mocks__/extra-extensions/gathered.ratm",
        "test/extract/__mocks__/extra-extensions/in-the-name-of.ratm",
        "test/extract/__mocks__/extra-extensions/innocent-javascript.js",
        "test/extract/__mocks__/extra-extensions/not-parsed-when-in-extra-extensions.yolo",
      ],
    );
  });

  it("heeds the baseDir for regular folder paths", () => {
    deepEqual(
      gatherInitialSources(
        ["ly/"],
        normalizeCruiseOptions({
          baseDir:
            "test/extract/__mocks__/gather-globbing/packages/odin/src/deep",
        }),
      ).map(pathToPosix),
      ["ly/index.js", "ly/nested.js"],
    );
  });

  it("heeds the baseDir for regular files", () => {
    deepEqual(
      gatherInitialSources(
        ["ly.js", "ly.spec.js"],
        normalizeCruiseOptions({
          baseDir:
            "test/extract/__mocks__/gather-globbing/packages/odin/src/deep",
        }),
      ).map(pathToPosix),
      ["ly.js", "ly.spec.js"],
    );
  });

  it("heeds the baseDir for globs", () => {
    deepEqual(
      gatherInitialSources(
        ["**/src/**/*.js"],
        normalizeCruiseOptions({
          baseDir: "test/extract/__mocks__/gather-globbing",
        }),
      ).map(pathToPosix),
      [
        "packages/baldr/src/bow.js",
        "packages/baldr/src/index.js",
        "packages/odin/src/deep/ly.js",
        "packages/odin/src/deep/ly.spec.js",
        "packages/odin/src/deep/ly/index.js",
        "packages/odin/src/deep/ly/nested.js",
      ],
    );
  });

  it("filters invalid symlinks", () => {
    equal(
      lstatSync(
        "./test/extract/__mocks__/invalid-symlink/index.js",
      ).isSymbolicLink(),
      true,
    );
    deepEqual(
      gatherInitialSources(["test/extract/__mocks__/invalid-symlink"]),
      [],
    );
  });
  describe("glob expansion does not walk into excluded directories", () => {
    let lBaseDir;
    let lSkipped;

    beforeEach(() => {
      lBaseDir = mkdtempSync(join(tmpdir(), "depcruise-glob-"));
      lSkipped = join(lBaseDir, "skipped");
      mkdirSync(join(lBaseDir, "src"));
      writeFileSync(join(lBaseDir, "src", "a.js"), "export const a = 1;");
      mkdirSync(join(lSkipped, "inner"), { recursive: true });
      writeFileSync(join(lSkipped, "inner", "b.js"), "export const b = 1;");
      // an unreadable directory makes a walk into it throw; pruning avoids it
      chmodSync(lSkipped, 0o000);
    });

    afterEach(() => {
      chmodSync(lSkipped, 0o700);
      rmSync(lBaseDir, { recursive: true, force: true });
    });

    it("exclude", () => {
      deepEqual(
        gatherInitialSources(["@(src)"], {
          baseDir: lBaseDir,
          exclude: { path: "^skipped" },
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        ["src/a.js"],
      );
    });

    it("doNotFollow", () => {
      deepEqual(
        gatherInitialSources(["@(src)"], {
          baseDir: lBaseDir,
          doNotFollow: { path: "^skipped" },
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        ["src/a.js"],
      );
    });

    it("exclude that matches the (literal) base of the glob", () => {
      deepEqual(
        gatherInitialSources(["skipped/**/*.js"], {
          baseDir: lBaseDir,
          exclude: { path: "^skipped" },
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        [],
      );
    });
  });

  it("follows symlinked directories when expanding a glob", () => {
    const lBaseDir = mkdtempSync(join(tmpdir(), "depcruise-glob-"));
    try {
      mkdirSync(join(lBaseDir, "real", "sub"), { recursive: true });
      writeFileSync(join(lBaseDir, "real", "sub", "a.js"), "export {};");
      mkdirSync(join(lBaseDir, "packages"));
      symlinkSync(
        join(lBaseDir, "real"),
        join(lBaseDir, "packages", "linked"),
        "dir",
      );

      deepEqual(
        gatherInitialSources(["packages/**/*.js"], {
          baseDir: lBaseDir,
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        ["packages/linked/sub/a.js"],
      );
    } finally {
      rmSync(lBaseDir, { recursive: true, force: true });
    }
  });

  it("does not loop forever on a symlink that points to its own ancestor", () => {
    const lBaseDir = mkdtempSync(join(tmpdir(), "depcruise-glob-"));
    try {
      mkdirSync(join(lBaseDir, "pkg"));
      writeFileSync(join(lBaseDir, "pkg", "a.js"), "export {};");
      symlinkSync(lBaseDir, join(lBaseDir, "pkg", "loop"), "dir");

      deepEqual(
        gatherInitialSources(["pkg/**/*.js"], {
          baseDir: lBaseDir,
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        ["pkg/a.js"],
      );
    } finally {
      rmSync(lBaseDir, { recursive: true, force: true });
    }
  });

  it("does not walk the whole file system on a symlink that points to its root", () => {
    const lBaseDir = mkdtempSync(join(tmpdir(), "depcruise-glob-"));
    try {
      mkdirSync(join(lBaseDir, "pkg"));
      writeFileSync(join(lBaseDir, "pkg", "a.js"), "export {};");
      symlinkSync(parse(lBaseDir).root, join(lBaseDir, "pkg", "loop"), "dir");

      deepEqual(
        gatherInitialSources(["pkg/**/*.js"], {
          baseDir: lBaseDir,
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        ["pkg/a.js"],
      );
    } finally {
      rmSync(lBaseDir, { recursive: true, force: true });
    }
  });

  it("does not recurse into an ancestor symlink when the glob matches directories", () => {
    const lBaseDir = mkdtempSync(join(tmpdir(), "depcruise-glob-"));
    try {
      mkdirSync(join(lBaseDir, "pkg"));
      writeFileSync(join(lBaseDir, "pkg", "a.js"), "export {};");
      symlinkSync(lBaseDir, join(lBaseDir, "pkg", "loop"), "dir");

      deepEqual(
        gatherInitialSources(["pkg/**"], {
          baseDir: lBaseDir,
          extraExtensionsToScan: [],
        }).map(pathToPosix),
        ["pkg/a.js"],
      );
    } finally {
      rmSync(lBaseDir, { recursive: true, force: true });
    }
  });

  it("does not probe an excluded symlink", () => {
    const lBaseDir = mkdtempSync(join(tmpdir(), "depcruise-glob-"));
    try {
      mkdirSync(join(lBaseDir, "pkg", "locked", "inner"), { recursive: true });
      writeFileSync(join(lBaseDir, "pkg", "a.js"), "export {};");
      writeFileSync(join(lBaseDir, "pkg", "locked", "b.js"), "export {};");
      symlinkSync(
        join(lBaseDir, "pkg", "locked", "inner"),
        join(lBaseDir, "pkg", "link"),
        "dir",
      );
      chmodSync(join(lBaseDir, "pkg", "locked"), 0o000);

      deepEqual(
        gatherInitialSources(["pkg/**/*.js"], {
          baseDir: lBaseDir,
          extraExtensionsToScan: [],
          exclude: { path: "pkg/(link|locked)" },
        }).map(pathToPosix),
        ["pkg/a.js"],
      );
    } finally {
      chmodSync(join(lBaseDir, "pkg", "locked"), 0o700);
      rmSync(lBaseDir, { recursive: true, force: true });
    }
  });
});
