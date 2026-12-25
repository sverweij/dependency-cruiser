import { deepEqual, equal } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import Cache from "#cache/cache.mjs";

const OUTPUTS_FOLDER = "test/cache/__outputs__/";
const EMPTY_CACHE = {
  modules: [],
  summary: {
    error: 0,
    warn: 0,
    info: 0,
    ignore: 0,
    totalCruised: 0,
    violations: [],
    optionsUsed: {},
  },
};

describe("[I] cache/cache - readCache", () => {
  it("returns an empty cache when trying to read from a non-existing one", async () => {
    const lCache = new Cache();
    deepEqual(await lCache.read("this/folder/does/not-exist"), EMPTY_CACHE);
  });

  it("returns an empty cache when trying to read from a file that is invalid JSON", async () => {
    const lCache = new Cache();
    deepEqual(
      await lCache.read("test/cache/__mocks__/cache/invalid-json"),
      EMPTY_CACHE,
    );
  });

  it("returns the contents of the cache when trying to read from an existing, valid json", async () => {
    const lCache = new Cache();
    deepEqual(
      await lCache.read("test/cache/__mocks__/cache/valid-minimal-cache"),
      {
        modules: [],
        summary: {},
        revisionData: {
          SHA1: "26fc7183127945393f77c8559f28bf623babe17f",
          changes: [],
        },
      },
    );
  });
});

describe("[I] cache/cache - writeCache", () => {
  before("remove __outputs__ folder", () => {
    rmSync(OUTPUTS_FOLDER, { recursive: true, force: true });
  });
  after("remove __outputs__ folder", () => {
    rmSync(OUTPUTS_FOLDER, { recursive: true, force: true });
  });

  it("writes the passed cruise options to the cache folder (which is created when it doesn't exist yet)", async () => {
    const lDummyCacheContents = {};
    const lCacheFolder = join(OUTPUTS_FOLDER, "write-cache");
    const lCache = new Cache();

    await lCache.write(lCacheFolder, lDummyCacheContents);
    deepEqual(await lCache.read(lCacheFolder), lDummyCacheContents);
  });

  it("writes the passed cruise options to the cache folder (folder already exists -> overwrite)", async () => {
    const lDummyCacheContents = {};
    const lSecondDummyCacheContents = {
      modules: [],
      summary: {},
      revisionData: { SHA1: "dummy-sha", changes: [] },
    };
    const lCacheFolder = join(OUTPUTS_FOLDER, "two-writes");
    const lCache = new Cache();

    await lCache.write(lCacheFolder, lDummyCacheContents);
    await lCache.write(lCacheFolder, lSecondDummyCacheContents);
    deepEqual(await lCache.read(lCacheFolder), lSecondDummyCacheContents);
  });

  it("writes the passed cruise options to the cache folder (which is created when it doesn't exist yet) - content based cached strategy", async () => {
    /** @type {import("../../types/cruise-result.mjs").ICruiseResult} */
    const lDummyCacheContents = {
      modules: [],
      summary: { optionsUsed: { baseDir: "test/cache/__mocks__/cache" } },
      revisionData: { SHA1: "dummy-sha", changes: [] },
    };
    const lCacheFolder = join(OUTPUTS_FOLDER, "write-cache-content-strategy");
    const lCache = new Cache("content");
    const lRevisionData = { SHA1: "dummy-sha", changes: [] };

    await lCache.write(lCacheFolder, lDummyCacheContents, lRevisionData);
    deepEqual(await lCache.read(lCacheFolder), lDummyCacheContents);
  });
});

describe("[I] cache/cache - canServeFromCache", () => {
  const lOriginalCacheFolder = join(
    OUTPUTS_FOLDER,
    "serve-from-cache-compatible",
  );
  /** @type import("../../types/cruise-result.mjs").ICruiseResult */
  const lMinimalCruiseResult = {
    modules: [],
    summary: {
      optionsUsed: {
        cache: {
          folder: lOriginalCacheFolder,
          strategy: "metadata",
        },
        args: "src test tools",
      },
    },
    revisionData: { cacheFormatVersion: 18.5, SHA1: "dummy-sha", changes: [] },
  };

  /** @type import("../../types/cruise-result.mjs").ICruiseResult */
  const lNoVersionCruiseResult = {
    modules: [],
    summary: {
      optionsUsed: {
        cache: {
          folder: lOriginalCacheFolder,
          strategy: "metadata",
        },
        args: "src test tools",
      },
    },
    revisionData: { SHA1: "dummy-sha", changes: [] },
  };

  /** @type import("../../types/cruise-result.mjs").ICruiseResult */
  const lOldVersionCruiseResult = {
    modules: [],
    summary: {
      optionsUsed: {
        cache: {
          folder: lOriginalCacheFolder,
          strategy: "metadata",
        },
        args: "src test tools",
      },
    },
    revisionData: { cacheFormatVersion: 15, SHA1: "dummy-sha", changes: [] },
  };

  it("returns false when cache not written yet", async () => {
    const lCacheFolder = join(OUTPUTS_FOLDER, "serve-from-cache");
    const lEmptyCruiseResult = { modules: [], summary: [] };
    const lCache = new Cache();

    const lResult = await lCache.canServeFromCache(
      { cache: { folder: lCacheFolder, strategy: "metadata" } },
      lEmptyCruiseResult,
      {
        SHA1: "dummy-sha",
        changes: [],
      },
    );
    equal(lResult, false);
  });

  it("returns false when the cache's format version is incompatible (no version)", async () => {
    const lCacheFolder = join(OUTPUTS_FOLDER, "serve-from-cache-sha-differs");
    const lCache = new Cache();
    const lFound = await lCache.canServeFromCache(
      {
        args: "src test tools",
        cache: { folder: lCacheFolder, strategy: "metadata" },
      },
      lNoVersionCruiseResult,
      {
        SHA1: "another-sha",
        changes: [],
      },
    );

    equal(lFound, false);
  });

  it("returns false when the cache's format version is incompatible (old version)", async () => {
    const lCacheFolder = join(OUTPUTS_FOLDER, "serve-from-cache-sha-differs");
    const lCache = new Cache();
    const lFound = await lCache.canServeFromCache(
      {
        args: "src test tools",
        cache: { folder: lCacheFolder, strategy: "metadata" },
      },
      lOldVersionCruiseResult,
      {
        SHA1: "another-sha",
        changes: [],
      },
    );

    equal(lFound, false);
  });

  it("returns false when the base SHA differs", async () => {
    const lCacheFolder = join(OUTPUTS_FOLDER, "serve-from-cache-sha-differs");
    const lCache = new Cache();
    const lFound = await lCache.canServeFromCache(
      {
        args: "src test tools",
        cache: { folder: lCacheFolder, strategy: "metadata" },
      },
      lMinimalCruiseResult,
      {
        SHA1: "another-sha",
        changes: [],
      },
    );

    equal(lFound, false);
  });

  it("returns false when a file was added", async () => {
    const lCacheFolder = join(OUTPUTS_FOLDER, "serve-from-cache-file-added");
    const lCache = new Cache();
    const lFound = await lCache.canServeFromCache(
      {
        args: "src test tools",
        cache: { folder: lCacheFolder, strategy: "metadata" },
      },
      lMinimalCruiseResult,
      {
        SHA1: "dummy-sha",
        changes: [
          {
            type: "added",
            name: "some-new-file.aap",
            checksum: "dummy-checksum",
          },
        ],
      },
    );

    equal(lFound, false);
  });

  it("returns false when cache written & revision data equal & options incompatible", async () => {
    const lCacheFolder = join(
      OUTPUTS_FOLDER,
      "serve-from-cache-options-incompatible",
    );
    const lCache = new Cache();
    const lFound = await lCache.canServeFromCache(
      {
        args: "src test tools configs",
        cache: { folder: lCacheFolder, strategy: "metadata" },
      },
      lMinimalCruiseResult,
      { SHA1: "dummy-sha", changes: [] },
    );

    equal(lFound, false);
  });

  it("returns true when cache written & revision data equal & options compatible", async () => {
    const lCache = new Cache();
    const lFound = await lCache.canServeFromCache(
      {
        args: "src test tools",
        cache: { folder: lOriginalCacheFolder, strategy: "metadata" },
      },
      lMinimalCruiseResult,
      { SHA1: "dummy-sha", changes: [] },
    );

    equal(lFound, true);
  });

  it("validates ruleSetDigest and resolutionDigest for the content strategy", async () => {
    const lCache = new Cache("content");
    const lCruiseOptions = {
      args: "src",
      baseDir: "test/cache/__mocks__/cache",
      rulesFile: "valid-minimal-cache/cache.json",
      ruleSet: { forbidden: [{ name: "r1", from: {}, to: {} }] },
      cache: { folder: lOriginalCacheFolder, strategy: "content" },
    };
    const lSeededResult = {
      modules: [
        {
          source: "valid-minimal-cache/cache.json",
          checksum: "abc",
          dependencies: [],
        },
      ],
      summary: { optionsUsed: lCruiseOptions },
      revisionData: {
        cacheFormatVersion: 18.5,
        SHA1: "unknown-in-content-cache-strategy",
        changes: [],
      },
    };

    // First call populates internal #revisionData with ruleSetDigest & resolutionDigest
    equal(
      await lCache.canServeFromCache(lCruiseOptions, lSeededResult, {
        SHA1: "unknown-in-content-cache-strategy",
        changes: [],
      }),
      false,
    );

    // Save the cache to capture the computed digests
    const lTempCacheFolder = join(OUTPUTS_FOLDER, "content-digest-check");
    await lCache.write(lTempCacheFolder, lSeededResult);
    const lWritten = await lCache.read(lTempCacheFolder);

    // Matching digests -> true
    const lCacheHit = new Cache("content");
    equal(
      await lCacheHit.canServeFromCache(lCruiseOptions, lWritten, {
        SHA1: "unknown-in-content-cache-strategy",
        changes: [],
      }),
      true,
    );

    // Different ruleSet -> false (ruleSetDigest mismatch)
    const lCacheRuleMiss = new Cache("content");
    equal(
      await lCacheRuleMiss.canServeFromCache(
        {
          ...lCruiseOptions,
          ruleSet: { forbidden: [{ name: "r2", from: {}, to: {} }] },
        },
        lWritten,
        {
          SHA1: "unknown-in-content-cache-strategy",
          changes: [],
        },
      ),
      false,
    );

    // Custom resolve plugins -> null resolutionDigest -> false
    const lCachePluginMiss = new Cache("content");
    equal(
      await lCachePluginMiss.canServeFromCache(
        lCruiseOptions,
        lWritten,
        {
          SHA1: "unknown-in-content-cache-strategy",
          changes: [],
        },
        {},
        { plugins: [{ name: "custom" }] },
      ),
      false,
    );
  });

  it("hashes absolute rulesFile paths instead of joining them onto baseDir", async () => {
    const lTempDir = mkdtempSync(join(tmpdir(), "depcruise-abs-rules-"));
    const lRulesFile = join(lTempDir, "rules.cjs");
    const lCacheFolder = join(lTempDir, "cache");
    try {
      writeFileSync(lRulesFile, "module.exports = { forbidden: [] };\n");
      const lOptions = {
        args: "src",
        baseDir: "test/cache/__mocks__/cache",
        rulesFile: lRulesFile,
        cache: { folder: lCacheFolder, strategy: "content" },
      };
      const lSeeded = {
        modules: [],
        summary: { optionsUsed: lOptions },
        revisionData: {
          cacheFormatVersion: 18.5,
          SHA1: "unknown-in-content-cache-strategy",
          changes: [],
        },
      };
      const lWriter = new Cache("content");
      await lWriter.canServeFromCache(lOptions, lSeeded, {
        SHA1: "unknown-in-content-cache-strategy",
        changes: [],
      });
      await lWriter.write(lCacheFolder, lSeeded);
      const lWritten = await lWriter.read(lCacheFolder);

      // Unchanged absolute rulesFile -> cache hit
      const lHit = new Cache("content");
      equal(
        await lHit.canServeFromCache(lOptions, lWritten, {
          SHA1: "unknown-in-content-cache-strategy",
          changes: [],
        }),
        true,
      );

      // Edited absolute rulesFile -> ruleSetDigest changes -> cache miss
      writeFileSync(
        lRulesFile,
        "module.exports = { forbidden: [{ name: 'r1' }] };\n",
      );
      const lMiss = new Cache("content");
      equal(
        await lMiss.canServeFromCache(lOptions, lWritten, {
          SHA1: "unknown-in-content-cache-strategy",
          changes: [],
        }),
        false,
      );
    } finally {
      rmSync(lTempDir, { recursive: true, force: true });
    }
  });
});

describe("[I] cache/cache - getIncrementalExtractionContext", () => {
  it("returns null for non-content strategy, maxDepth > 0, empty modules, mismatched digest, or no checksummed modules", () => {
    const lBaseOptions = {
      args: "src",
      baseDir: "test/cache/__mocks__/cache",
      cache: { folder: "tmp", strategy: "content" },
    };
    const lCache = new Cache("content");

    // Non-content strategy
    equal(
      lCache.getIncrementalExtractionContext(
        { ...lBaseOptions, cache: { folder: "tmp", strategy: "metadata" } },
        { modules: [], summary: { optionsUsed: {} } },
      ),
      null,
    );

    // maxDepth > 0
    equal(
      lCache.getIncrementalExtractionContext(
        { ...lBaseOptions, maxDepth: 2 },
        {
          modules: [{ source: "a.js", checksum: "x", dependencies: [] }],
          summary: { optionsUsed: lBaseOptions },
          revisionData: { cacheFormatVersion: 18.5, SHA1: "x", changes: [] },
        },
      ),
      null,
    );

    // Mismatched resolutionDigest
    equal(
      lCache.getIncrementalExtractionContext(lBaseOptions, {
        modules: [{ source: "a.js", checksum: "x", dependencies: [] }],
        summary: { optionsUsed: lBaseOptions },
        revisionData: {
          cacheFormatVersion: 18.5,
          SHA1: "x",
          changes: [],
          resolutionDigest: "wrong-digest",
        },
      }),
      null,
    );

    // Custom resolve plugins (null resolutionDigest)
    equal(
      lCache.getIncrementalExtractionContext(
        lBaseOptions,
        {
          modules: [{ source: "a.js", checksum: "x", dependencies: [] }],
          summary: { optionsUsed: lBaseOptions },
          revisionData: {
            cacheFormatVersion: 18.5,
            SHA1: "x",
            changes: [],
            resolutionDigest: null,
          },
        },
        {},
        { plugins: [{ name: "custom" }] },
      ),
      null,
    );

    // No interesting checksummed modules
    const lValidCache = new Cache("content");
    equal(
      lValidCache.getIncrementalExtractionContext(lBaseOptions, {
        modules: [{ source: "fs", coreModule: true, dependencies: [] }],
        summary: { optionsUsed: lBaseOptions },
        revisionData: {
          cacheFormatVersion: 18.5,
          SHA1: "x",
          changes: [],
          resolutionDigest: "still-wrong",
        },
      }),
      null,
    );
  });

  it("returns null when all modules are core/unchecksummed even with a matching resolutionDigest", async () => {
    const lBaseOptions = {
      args: "src",
      baseDir: "test/cache/__mocks__/cache",
      cache: { folder: "tmp", strategy: "content" },
    };
    const lCache = new Cache("content");
    const lResult = {
      modules: [{ source: "fs", coreModule: true, dependencies: [] }],
      summary: { optionsUsed: lBaseOptions },
      revisionData: {
        cacheFormatVersion: 18.5,
        SHA1: "unknown-in-content-cache-strategy",
        changes: [],
      },
    };
    await lCache.canServeFromCache(lBaseOptions, lResult, {
      SHA1: "unknown-in-content-cache-strategy",
      changes: [],
    });
    const lTempFolder = join(OUTPUTS_FOLDER, "inc-no-checksummed");
    await lCache.write(lTempFolder, lResult);
    const lWritten = await lCache.read(lTempFolder);

    equal(lCache.getIncrementalExtractionContext(lBaseOptions, lWritten), null);
    rmSync(lTempFolder, { recursive: true, force: true });
  });

  it("returns an incremental extraction context when called directly without prior canServeFromCache", async () => {
    const lOptionsNoBaseDir = {
      args: "src",
      rulesFile: "test/cache/__mocks__/cache/valid-minimal-cache/cache.json",
      cache: { folder: "tmp", strategy: "content" },
    };
    const lWriterCache = new Cache("content");
    const lResult = {
      modules: [
        {
          source: "test/cache/__mocks__/cache/valid-minimal-cache/cache.json",
          checksum: "abc",
          dependencies: [],
        },
      ],
      summary: { optionsUsed: lOptionsNoBaseDir },
      revisionData: {
        cacheFormatVersion: 18.5,
        SHA1: "unknown-in-content-cache-strategy",
        changes: [],
      },
    };
    await lWriterCache.canServeFromCache(lOptionsNoBaseDir, lResult, {
      SHA1: "unknown-in-content-cache-strategy",
      changes: [],
    });
    const lTempFolder = join(OUTPUTS_FOLDER, "inc-direct-context");
    await lWriterCache.write(lTempFolder, lResult);
    const lWritten = await lWriterCache.read(lTempFolder);

    const lFreshCache = new Cache("content");
    const lContext = lFreshCache.getIncrementalExtractionContext(
      lOptionsNoBaseDir,
      lWritten,
    );
    equal(typeof lContext?.getDirtySources, "function");
    equal(typeof lContext?.getReusableModule, "function");

    // Bails out when focus or exclude.dynamic could have scrubbed cached dependencies
    equal(
      lFreshCache.getIncrementalExtractionContext(
        { ...lOptionsNoBaseDir, focus: { path: "^src/a\\.js$" } },
        lWritten,
      ),
      null,
    );
    equal(
      lFreshCache.getIncrementalExtractionContext(lOptionsNoBaseDir, {
        ...lWritten,
        summary: {
          ...lWritten.summary,
          optionsUsed: {
            ...lWritten.summary.optionsUsed,
            focus: { path: "^src/a\\.js$" },
          },
        },
      }),
      null,
    );
    equal(
      lFreshCache.getIncrementalExtractionContext(
        { ...lOptionsNoBaseDir, exclude: { dynamic: true } },
        lWritten,
      ),
      null,
    );
    equal(
      lFreshCache.getIncrementalExtractionContext(lOptionsNoBaseDir, {
        ...lWritten,
        summary: {
          ...lWritten.summary,
          optionsUsed: {
            ...lWritten.summary.optionsUsed,
            exclude: { dynamic: false },
          },
        },
      }),
      null,
    );

    rmSync(lTempFolder, { recursive: true, force: true });
  });
});

describe("[I] cache/cache - compression", () => {
  before("remove __outputs__ folder", () => {
    rmSync(OUTPUTS_FOLDER, { recursive: true, force: true });
  });
  after("remove __outputs__ folder", () => {
    rmSync(OUTPUTS_FOLDER, { recursive: true, force: true });
  });

  const lCacheFolderContent = {
    modules: [],
    summary: { optionsUsed: { baseDir: "test/cache/__mocks__/cache" } },
    revisionData: { SHA1: "dummy-sha", changes: [] },
  };

  it("read & write remain transparent when pCompress === true", async () => {
    const lCache = new Cache("metadata", true);
    const lCacheFolder = join(OUTPUTS_FOLDER, "compression-transparent-true");
    await lCache.write(lCacheFolder, lCacheFolderContent);
    deepEqual(await lCache.read(lCacheFolder), lCacheFolderContent);
  });

  it("read & write remain transparent when pCompress === false", async () => {
    const lCache = new Cache("metadata", false);
    const lCacheFolder = join(OUTPUTS_FOLDER, "compression-transparent-false");
    await lCache.write(lCacheFolder, lCacheFolderContent);
    deepEqual(await lCache.read(lCacheFolder), lCacheFolderContent);
  });

  it("compresses the cache when pCompress === true", async () => {
    const lCacheFolder = join(OUTPUTS_FOLDER, "compression-compress-when-true");
    const lCache = new Cache("metadata", true);
    await lCache.write(lCacheFolder, lCacheFolderContent);
    const lCompressedCacheContents = readFileSync(
      join(lCacheFolder, "cache.json"),
    );
    const lCacheContentsString = brotliDecompressSync(
      lCompressedCacheContents,
    ).toString("utf8");
    const lCacheContents = JSON.parse(lCacheContentsString);
    deepEqual(lCacheContents, lCacheFolderContent);
  });

  it("does _not_ compress the cache when pCompress is false", async () => {
    const lCacheFolder = join(
      OUTPUTS_FOLDER,
      "compression-no-compress-when-false",
    );
    const lCache = new Cache("metadata", false);
    await lCache.write(lCacheFolder, lCacheFolderContent);
    const lCacheContentsString = readFileSync(
      join(lCacheFolder, "cache.json"),
      {
        encoding: "utf8",
      },
    );
    const lCacheContents = JSON.parse(lCacheContentsString);
    deepEqual(lCacheContents, lCacheFolderContent);
  });

  it("does _not_ compress the cache when pCompress isn't provided", async () => {
    const lCacheFolder = join(
      OUTPUTS_FOLDER,
      "compression-no-compress-when-not-provided",
    );
    const lCache = new Cache("metadata");
    await lCache.write(lCacheFolder, lCacheFolderContent);
    const lCacheContentsString = readFileSync(
      join(lCacheFolder, "cache.json"),
      {
        encoding: "utf8",
      },
    );
    const lCacheContents = JSON.parse(lCacheContentsString);
    deepEqual(lCacheContents, lCacheFolderContent);
  });
});
