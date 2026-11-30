import { deepEqual, equal, notEqual, ok } from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { clearHashesCache, getFileHashSync } from "#cache/helpers.mjs";
import {
  computeDirtySources,
  computeResolutionDigest,
  createIncrementalExtractionContext,
  stemKeysForPath,
  stripAnalysisFields,
} from "#cache/incremental-extraction.mjs";

function writeFiles(pRoot, pFiles) {
  for (const [lRelPath, lContent] of Object.entries(pFiles)) {
    const lAbsPath = join(pRoot, lRelPath);
    mkdirSync(dirname(lAbsPath), { recursive: true });
    writeFileSync(lAbsPath, lContent);
  }
}

describe("[U] cache/incremental-extraction - helpers", () => {
  it("stripAnalysisFields removes analyze-added dependency properties only", () => {
    const lRaw = stripAnalysisFields({
      module: "./bar",
      resolved: "src/bar.mjs",
      coreModule: false,
      followable: true,
      couldNotResolve: false,
      dependencyTypes: ["local"],
      dynamic: false,
      exoticallyRequired: false,
      moduleSystem: "es6",
      protocol: "",
      mimeType: "",
      valid: true,
      rules: [{ name: "r1", severity: "error" }],
      circular: true,
      cycle: [{ name: "src/a.mjs", dependencyTypes: ["local"] }],
      instability: 0.5,
    });

    deepEqual(lRaw, {
      module: "./bar",
      resolved: "src/bar.mjs",
      coreModule: false,
      followable: true,
      couldNotResolve: false,
      dependencyTypes: ["local"],
      dynamic: false,
      exoticallyRequired: false,
      moduleSystem: "es6",
      protocol: "",
      mimeType: "",
    });
  });

  it("stemKeysForPath normalizes separators, extensions, and index files", () => {
    deepEqual(stemKeysForPath("src\\foo\\bar.d.mts"), ["src/foo/bar"]);
    deepEqual(stemKeysForPath("src/foo/index.ts"), [
      "src/foo/index",
      "src/foo",
    ]);
    deepEqual(stemKeysForPath("index.js"), ["index", "."]);
    deepEqual(stemKeysForPath("data/config.json"), ["data/config"]);
  });
});

describe("[I] cache/incremental-extraction - computeResolutionDigest", () => {
  let lTempDir = "";

  beforeEach(() => {
    clearHashesCache();
    lTempDir = mkdtempSync(join(tmpdir(), "depcruise-res-digest-"));
  });

  afterEach(() => {
    rmSync(lTempDir, { recursive: true, force: true });
  });

  it("returns null when custom resolve plugins are configured", () => {
    equal(
      computeResolutionDigest(
        lTempDir,
        {},
        {},
        { plugins: [{ name: "custom" }] },
      ),
      null,
    );
  });

  it("handles missing base directories and omitted option objects gracefully", () => {
    const lDigest = computeResolutionDigest(join(lTempDir, "does-not-exist"));
    equal(typeof lDigest, "string");
    ok(lDigest.length > 0);
  });

  it("changes when resolution config files or extraction options change, ignores ignored dirs and non-extraction rules", () => {
    writeFiles(lTempDir, {
      "package.json": JSON.stringify({ name: "fixture", version: "1.0.0" }),
      "packages/a/tsconfig.json": JSON.stringify({ compilerOptions: {} }),
      "node_modules/pkg/package.json": JSON.stringify({ name: "ignored" }),
    });

    const lBaseline = computeResolutionDigest(
      lTempDir,
      { ruleSet: { forbidden: [{ name: "r1", from: {}, to: {} }] } },
      { tsConfig: { options: { strict: true } }, babelConfig: {} },
      { extensions: [".ts", ".js"] },
    );
    const lSameWithNewPathRule = computeResolutionDigest(
      lTempDir,
      {
        ruleSet: {
          forbidden: [
            { name: "r1", from: {}, to: {} },
            { name: "r2", from: { path: "^a" }, to: { path: "^b" } },
          ],
        },
      },
      { tsConfig: { options: { strict: true } }, babelConfig: {} },
      { extensions: [".ts", ".js"] },
    );
    equal(lSameWithNewPathRule, lBaseline);

    // Changing a license rule affects extraction (resolveLicenses)
    const lWithLicenseRule = computeResolutionDigest(
      lTempDir,
      {
        ruleSet: {
          forbidden: [{ name: "lic", from: {}, to: { license: "GPL" } }],
        },
      },
      { tsConfig: { options: { strict: true } }, babelConfig: {} },
      { extensions: [".ts", ".js"] },
    );
    notEqual(lWithLicenseRule, lBaseline);

    // Changing node_modules/pkg/package.json does NOT affect digest
    writeFiles(lTempDir, {
      "node_modules/pkg/package.json": JSON.stringify({ name: "changed" }),
    });
    clearHashesCache();
    equal(
      computeResolutionDigest(
        lTempDir,
        { ruleSet: { forbidden: [{ name: "r1", from: {}, to: {} }] } },
        { tsConfig: { options: { strict: true } }, babelConfig: {} },
        { extensions: [".ts", ".js"] },
      ),
      lBaseline,
    );

    // Changing package.json DOES affect digest
    writeFiles(lTempDir, {
      "package.json": JSON.stringify({ name: "fixture", version: "2.0.0" }),
    });
    clearHashesCache();
    notEqual(
      computeResolutionDigest(
        lTempDir,
        { ruleSet: { forbidden: [{ name: "r1", from: {}, to: {} }] } },
        { tsConfig: { options: { strict: true } }, babelConfig: {} },
        { extensions: [".ts", ".js"] },
      ),
      lBaseline,
    );
  });
});

describe("[I] cache/incremental-extraction - computeDirtySources & context", () => {
  let lTempDir = "";

  beforeEach(() => {
    clearHashesCache();
    lTempDir = mkdtempSync(join(tmpdir(), "depcruise-dirty-"));
  });

  afterEach(() => {
    rmSync(lTempDir, { recursive: true, force: true });
  });

  it("marks added, shadowed, deleted-target, and newly resolvable bare/relative importers dirty", () => {
    writeFiles(lTempDir, {
      "src/clean.js": "export const clean = 1;\n",
      "src/core-importer.js": "import fs from 'node:fs';\nexport default fs;\n",
      "src/shadow-importer.js": "import './helper';\n",
      "src/helper/index.js": "export const h = 1;\n",
      "src/helper.js": "export const h = 2;\n",
      "src/deleted-importer.js": "import './gone';\n",
      "src/unresolved-rel.js": "import './newly-added';\n",
      "src/unresolved-bare.js": "import 'my-pkg/newly-added';\n",
      "src/unresolved-unmatched.js": "import './still-missing';\n",
      "src/unresolved-empty.js": "// no module\n",
      "src/newly-added.js": "export const n = 1;\n",
    });

    const lCached = new Map([
      [
        "src/clean.js",
        {
          source: "src/clean.js",
          checksum: getFileHashSync(join(lTempDir, "src/clean.js")),
          dependencies: [],
          experimentalStats: { size: 24, topLevelStatementCount: 1 },
        },
      ],
      [
        "src/core-importer.js",
        {
          source: "src/core-importer.js",
          checksum: getFileHashSync(join(lTempDir, "src/core-importer.js")),
          dependencies: [
            {
              module: "node:fs",
              resolved: "fs",
              coreModule: true,
              couldNotResolve: false,
            },
          ],
        },
      ],
      [
        "src/shadow-importer.js",
        {
          source: "src/shadow-importer.js",
          checksum: getFileHashSync(join(lTempDir, "src/shadow-importer.js")),
          dependencies: [
            {
              module: "./helper",
              resolved: "src/helper/index.js",
              coreModule: false,
              couldNotResolve: false,
            },
          ],
        },
      ],
      [
        "src/helper/index.js",
        {
          source: "src/helper/index.js",
          checksum: getFileHashSync(join(lTempDir, "src/helper/index.js")),
          dependencies: [],
        },
      ],
      [
        "src/deleted-importer.js",
        {
          source: "src/deleted-importer.js",
          checksum: getFileHashSync(join(lTempDir, "src/deleted-importer.js")),
          dependencies: [
            {
              module: "./gone",
              resolved: "src/gone.js",
              coreModule: false,
              couldNotResolve: false,
            },
          ],
        },
      ],
      [
        "src/gone.js",
        {
          source: "src/gone.js",
          checksum: "old",
          dependencies: [],
        },
      ],
      [
        "src/unresolved-rel.js",
        {
          source: "src/unresolved-rel.js",
          checksum: getFileHashSync(join(lTempDir, "src/unresolved-rel.js")),
          dependencies: [
            {
              module: "./newly-added",
              resolved: "./newly-added",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/unresolved-bare.js",
        {
          source: "src/unresolved-bare.js",
          checksum: getFileHashSync(join(lTempDir, "src/unresolved-bare.js")),
          dependencies: [
            {
              module: "my-pkg/newly-added",
              resolved: "my-pkg/newly-added",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/unresolved-unmatched.js",
        {
          source: "src/unresolved-unmatched.js",
          checksum: getFileHashSync(
            join(lTempDir, "src/unresolved-unmatched.js"),
          ),
          dependencies: [
            {
              module: "./still-missing",
              resolved: "./still-missing",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/unresolved-empty.js",
        {
          source: "src/unresolved-empty.js",
          checksum: getFileHashSync(join(lTempDir, "src/unresolved-empty.js")),
          dependencies: [
            {
              module: "",
              resolved: "",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
    ]);

    const lDirty = computeDirtySources(
      [
        "src/clean.js",
        "src/core-importer.js",
        "src/shadow-importer.js",
        "src/helper/index.js",
        "src/helper.js",
        "src/deleted-importer.js",
        "src/unresolved-rel.js",
        "src/unresolved-bare.js",
        "src/unresolved-unmatched.js",
        "src/unresolved-empty.js",
        "src/newly-added.js",
      ],
      lCached,
      lTempDir,
      [
        { name: "packages/my-pkg/newly-added.js", type: "added" },
        { name: "src/clean.js", type: "modified" },
      ],
    );

    ok(lDirty.has("src/helper.js"));
    ok(lDirty.has("src/newly-added.js"));
    ok(lDirty.has("src/shadow-importer.js"));
    ok(lDirty.has("src/deleted-importer.js"));
    ok(lDirty.has("src/unresolved-rel.js"));
    ok(lDirty.has("src/unresolved-bare.js"));
    equal(lDirty.has("src/clean.js"), false);
    equal(lDirty.has("src/core-importer.js"), false);
    equal(lDirty.has("src/unresolved-unmatched.js"), false);
    equal(lDirty.has("src/unresolved-empty.js"), false);

    // Context reuse checks
    const lContext = createIncrementalExtractionContext(lTempDir, lCached);
    deepEqual(lContext.getReusableModule("src/clean.js", {}), {
      dependencies: [],
    });
    deepEqual(
      lContext.getReusableModule("src/clean.js", { experimentalStats: true }),
      {
        dependencies: [],
        experimentalStats: { size: 24, topLevelStatementCount: 1 },
      },
    );
    // Missing experimentalStats on cached module -> returns null when requested
    equal(
      lContext.getReusableModule("src/helper/index.js", {
        experimentalStats: true,
      }),
      null,
    );
    // Unknown file -> returns null
    equal(lContext.getReusableModule("src/unknown.js", {}), null);
    // Modified file on disk -> checksum mismatch -> returns null
    writeFileSync(join(lTempDir, "src/clean.js"), "export const clean = 2;\n");
    clearHashesCache();
    equal(lContext.getReusableModule("src/clean.js", {}), null);
    // Missing target not in cached keys -> fileExists returns false
    unlinkSync(join(lTempDir, "src/helper/index.js"));
    const lDirtyAfterDelete = lContext.getDirtySources([
      "src/shadow-importer.js",
    ]);
    ok(lDirtyAfterDelete.has("src/shadow-importer.js"));
  });

  it("handles unresolved dependency when no files were added", () => {
    writeFiles(lTempDir, {
      "src/a.js": "import './missing';\n",
    });
    const lCached = new Map([
      [
        "src/a.js",
        {
          source: "src/a.js",
          checksum: getFileHashSync(join(lTempDir, "src/a.js")),
          dependencies: [
            {
              module: "./missing",
              resolved: "./missing",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
    ]);

    const lDirty = computeDirtySources(["src/a.js"], lCached, lTempDir);
    equal(lDirty.size, 0);
  });
});
