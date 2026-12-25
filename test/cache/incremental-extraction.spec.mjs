import { deepEqual, equal, notEqual, ok } from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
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
import extract from "#extract/index.mjs";
import normalizeResolveOptions from "#main/resolve-options/normalize.mjs";
import { normalizeCruiseOptions } from "#main/options/normalize.mjs";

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
    deepEqual(stemKeysForPath("src/ui/widget.vue"), ["src/ui/widget"]);
    deepEqual(stemKeysForPath("src/ui/widget.svelte"), ["src/ui/widget"]);
    deepEqual(stemKeysForPath("src/notes.coffee.md"), ["src/notes"]);
    deepEqual(stemKeysForPath("src/ui/page.astro", [".astro"]), [
      "src/ui/page",
    ]);
    deepEqual(stemKeysForPath(".js"), [".js"]);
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

  it("returns null when custom resolve plugins or non-serializable resolve options are configured", () => {
    equal(
      computeResolutionDigest(
        lTempDir,
        {},
        {},
        { plugins: [{ name: "custom" }] },
      ),
      null,
    );
    equal(
      computeResolutionDigest(lTempDir, {}, {}, { customFn: () => "dynamic" }),
      null,
    );
    equal(
      computeResolutionDigest(lTempDir, {}, {}, { nested: [/^src\//] }),
      null,
    );
  });

  it("returns null when transpileOptions contain non-serializable values", () => {
    equal(
      computeResolutionDigest(
        lTempDir,
        {},
        { babelConfig: { plugins: [() => ({})] } },
        {},
      ),
      null,
    );
    equal(
      computeResolutionDigest(
        lTempDir,
        {},
        { babelConfig: { ignore: [/node_modules/] } },
        {},
      ),
      null,
    );
  });

  it("includes symlinked config files in the digest and ignores broken or non-config symlinks", () => {
    const lExternalManifest = join(lTempDir, "shared-package.json");
    const lExternalReadme = join(lTempDir, "shared-readme.md");
    const lProjectDir = join(lTempDir, "project");
    mkdirSync(lProjectDir, { recursive: true });
    writeFileSync(
      lExternalManifest,
      JSON.stringify({ name: "linked", dependencies: { depA: "1.0.0" } }),
    );
    writeFileSync(lExternalReadme, "# readme\n");
    symlinkSync(lExternalManifest, join(lProjectDir, "package.json"), "file");
    symlinkSync(lExternalReadme, join(lProjectDir, "README.md"), "file");
    symlinkSync(
      join(lTempDir, "does-not-exist.json"),
      join(lProjectDir, "tsconfig.json"),
      "file",
    );

    const lBaseline = computeResolutionDigest(lProjectDir);
    ok(typeof lBaseline === "string");

    // Editing non-config symlink target does NOT affect digest
    writeFileSync(lExternalReadme, "# updated readme\n");
    clearHashesCache();
    equal(computeResolutionDigest(lProjectDir), lBaseline);

    // Editing symlinked package.json target DOES change digest
    writeFileSync(
      lExternalManifest,
      JSON.stringify({ name: "linked", dependencies: { depB: "2.0.0" } }),
    );
    clearHashesCache();
    notEqual(computeResolutionDigest(lProjectDir), lBaseline);
  });

  it("derives license and deprecation digest flags from active (non-ignored) rules only", () => {
    const lNoMetaRules = computeResolutionDigest(lTempDir, {
      ruleSet: { forbidden: [{ name: "r1", from: {}, to: {} }] },
    });
    const lIgnoredLicenseRule = computeResolutionDigest(lTempDir, {
      ruleSet: {
        forbidden: [
          {
            name: "no-gpl",
            severity: "ignore",
            from: {},
            to: { license: "GPL" },
          },
        ],
      },
    });
    const lActiveLicenseRule = computeResolutionDigest(lTempDir, {
      ruleSet: {
        forbidden: [
          {
            name: "no-gpl",
            severity: "error",
            from: {},
            to: { license: "GPL" },
          },
        ],
      },
    });
    const lIgnoredAllowedDeprecation = computeResolutionDigest(lTempDir, {
      ruleSet: {
        allowedSeverity: "ignore",
        allowed: [{ from: {}, to: { dependencyTypes: ["deprecated"] } }],
      },
    });
    const lActiveAllowedDeprecation = computeResolutionDigest(lTempDir, {
      ruleSet: {
        allowedSeverity: "error",
        allowed: [{ from: {}, to: { dependencyTypes: ["deprecated"] } }],
      },
    });

    equal(lIgnoredLicenseRule, lNoMetaRules);
    notEqual(lActiveLicenseRule, lIgnoredLicenseRule);
    equal(lIgnoredAllowedDeprecation, lNoMetaRules);
    notEqual(lActiveAllowedDeprecation, lIgnoredAllowedDeprecation);
  });

  it("fingerprints all resolution-affecting pResolveOptions fields while ignoring runtime keys", () => {
    const lBaseline = computeResolutionDigest(
      lTempDir,
      {},
      {},
      {
        extensions: [".ts", ".js"],
        extensionAlias: { ".js": [".ts", ".js"] },
        aliasFields: ["browser"],
        mainFiles: ["index"],
        importsFields: ["imports"],
        fileSystem: { readFileSync: () => "" },
        bustTheCache: true,
        ignoredUndefined: undefined,
      },
    );
    ok(typeof lBaseline === "string");

    // Different runtime/cache fields produce the same digest
    const lSameRuntime = computeResolutionDigest(
      lTempDir,
      {},
      {},
      {
        importsFields: ["imports"],
        mainFiles: ["index"],
        aliasFields: ["browser"],
        extensionAlias: { ".js": [".ts", ".js"] },
        extensions: [".ts", ".js"],
        fileSystem: { readFileSync: () => "other" },
        bustTheCache: false,
        cache: true,
      },
    );
    equal(lSameRuntime, lBaseline);

    // Changing extensionAlias, aliasFields, mainFiles, or importsFields changes digest
    notEqual(
      computeResolutionDigest(
        lTempDir,
        {},
        {},
        {
          extensions: [".ts", ".js"],
          extensionAlias: { ".js": [".mts", ".js"] },
          aliasFields: ["browser"],
          mainFiles: ["index"],
          importsFields: ["imports"],
        },
      ),
      lBaseline,
    );
    notEqual(
      computeResolutionDigest(
        lTempDir,
        {},
        {},
        {
          extensions: [".ts", ".js"],
          extensionAlias: { ".js": [".ts", ".js"] },
          aliasFields: ["module"],
          mainFiles: ["index"],
          importsFields: ["imports"],
        },
      ),
      lBaseline,
    );
    notEqual(
      computeResolutionDigest(
        lTempDir,
        {},
        {},
        {
          extensions: [".ts", ".js"],
          extensionAlias: { ".js": [".ts", ".js"] },
          aliasFields: ["browser"],
          mainFiles: ["main"],
          importsFields: ["imports"],
        },
      ),
      lBaseline,
    );
    notEqual(
      computeResolutionDigest(
        lTempDir,
        {},
        {},
        {
          extensions: [".ts", ".js"],
          extensionAlias: { ".js": [".ts", ".js"] },
          aliasFields: ["browser"],
          mainFiles: ["index"],
          importsFields: ["customImports"],
        },
      ),
      lBaseline,
    );
  });

  it("scans project dirs like dist/build, skips configured cache folder, and hashes explicit tsConfig fileName", () => {
    const lProjectDir = join(lTempDir, "project");
    const lExternalTsConfig = join(lTempDir, "custom-ts-paths.json");
    writeFiles(lProjectDir, {
      "package.json": JSON.stringify({ name: "proj" }),
      "dist/package.json": JSON.stringify({ type: "module" }),
      ".my-cache/package.json": JSON.stringify({ ignored: true }),
    });
    writeFileSync(
      lExternalTsConfig,
      JSON.stringify({ compilerOptions: { paths: { "@app/*": ["src/*"] } } }),
    );

    const lOptions = {
      cache: { folder: ".my-cache", strategy: "content" },
      tsConfig: { fileName: "../custom-ts-paths.json" },
    };
    const lBaseline = computeResolutionDigest(lProjectDir, lOptions);
    ok(typeof lBaseline === "string");

    // Editing package.json inside configured cache folder does NOT change digest
    writeFiles(lProjectDir, {
      ".my-cache/package.json": JSON.stringify({ ignored: "updated" }),
    });
    clearHashesCache();
    equal(computeResolutionDigest(lProjectDir, lOptions), lBaseline);

    // Editing package.json inside dist/ DOES change digest
    writeFiles(lProjectDir, {
      "dist/package.json": JSON.stringify({ type: "commonjs" }),
    });
    clearHashesCache();
    const lAfterDistEdit = computeResolutionDigest(lProjectDir, lOptions);
    notEqual(lAfterDistEdit, lBaseline);

    // Editing external custom-named tsConfig.fileName DOES change digest
    writeFileSync(
      lExternalTsConfig,
      JSON.stringify({ compilerOptions: { paths: { "@app/*": ["lib/*"] } } }),
    );
    clearHashesCache();
    notEqual(computeResolutionDigest(lProjectDir, lOptions), lAfterDistEdit);

    // Also covers resolveOptions.tsConfig and ruleSet.options.tsConfig.fileName
    const lViaResolve = computeResolutionDigest(
      lProjectDir,
      {},
      {},
      { tsConfig: lExternalTsConfig },
    );
    const lViaRuleSet = computeResolutionDigest(lProjectDir, {
      ruleSet: {
        options: { tsConfig: { fileName: "../custom-ts-paths.json" } },
      },
    });
    ok(typeof lViaResolve === "string");
    ok(typeof lViaRuleSet === "string");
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

  it("marks aliased/subpath, trailing-slash, and non-JS/TS extension importers dirty", () => {
    writeFiles(lTempDir, {
      "src/alias-importer.js": "import '#utl/new-helper.mjs';\n",
      "src/trailing-slash.js": "import './later/';\n",
      "src/query-param.js": "import './later.js?raw';\n",
      "src/query-dir-slash.js": "import './later/?raw';\n",
      "src/root-slash.js": "import './';\n",
      "src/vue-shadow.js": "import './widget';\n",
      "src/widget/index.js": "export default 1;\n",
      "src/widget.vue": "<script>export default 2;</script>\n",
      "src/astro-importer.js": "import './page';\n",
      "src/page.astro": "---\n---\n",
      "src/later.js": "export const laterFile = 1;\n",
      "src/later/index.js": "export const later = 1;\n",
      "src/index.js": "export const root = 1;\n",
      "src/utl/new-helper.mjs": "export const helper = 1;\n",
    });

    const lCached = new Map([
      [
        "src/alias-importer.js",
        {
          source: "src/alias-importer.js",
          checksum: getFileHashSync(join(lTempDir, "src/alias-importer.js")),
          dependencies: [
            {
              module: "#utl/new-helper.mjs",
              resolved: "#utl/new-helper.mjs",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/trailing-slash.js",
        {
          source: "src/trailing-slash.js",
          checksum: getFileHashSync(join(lTempDir, "src/trailing-slash.js")),
          dependencies: [
            {
              module: "./later/",
              resolved: "./later/",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/query-param.js",
        {
          source: "src/query-param.js",
          checksum: getFileHashSync(join(lTempDir, "src/query-param.js")),
          dependencies: [
            {
              module: "./later.js?raw",
              resolved: "./later.js?raw",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/query-dir-slash.js",
        {
          source: "src/query-dir-slash.js",
          checksum: getFileHashSync(join(lTempDir, "src/query-dir-slash.js")),
          dependencies: [
            {
              module: "./later/?raw",
              resolved: "./later/?raw",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/root-slash.js",
        {
          source: "src/root-slash.js",
          checksum: getFileHashSync(join(lTempDir, "src/root-slash.js")),
          dependencies: [
            {
              module: "./",
              resolved: "./",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/vue-shadow.js",
        {
          source: "src/vue-shadow.js",
          checksum: getFileHashSync(join(lTempDir, "src/vue-shadow.js")),
          dependencies: [
            {
              module: "./widget",
              resolved: "src/widget/index.js",
              coreModule: false,
              couldNotResolve: false,
            },
          ],
        },
      ],
      [
        "src/widget/index.js",
        {
          source: "src/widget/index.js",
          checksum: getFileHashSync(join(lTempDir, "src/widget/index.js")),
          dependencies: [],
        },
      ],
      [
        "src/astro-importer.js",
        {
          source: "src/astro-importer.js",
          checksum: getFileHashSync(join(lTempDir, "src/astro-importer.js")),
          dependencies: [
            {
              module: "./page",
              resolved: "./page",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
    ]);

    const lDirty = computeDirtySources(
      [
        "src/alias-importer.js",
        "src/trailing-slash.js",
        "src/query-param.js",
        "src/query-dir-slash.js",
        "src/root-slash.js",
        "src/vue-shadow.js",
        "src/widget/index.js",
        "src/widget.vue",
        "src/astro-importer.js",
        "src/page.astro",
        "src/later.js",
        "src/later/index.js",
        "src/index.js",
        "src/utl/new-helper.mjs",
      ],
      lCached,
      lTempDir,
      [],
      [".js", ".mjs", ".vue", ".astro"],
    );

    ok(lDirty.has("src/alias-importer.js"));
    ok(lDirty.has("src/trailing-slash.js"));
    ok(lDirty.has("src/query-param.js"));
    ok(lDirty.has("src/query-dir-slash.js"));
    ok(lDirty.has("src/root-slash.js"));
    ok(lDirty.has("src/vue-shadow.js"));
    ok(lDirty.has("src/astro-importer.js"));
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

  it("marks unresolved relative imports dirty when non-scannable targets appear on disk", () => {
    writeFiles(lTempDir, {
      "src/explicit-json.js": "import './data.json';\n",
      "src/extless-json.js": "import './implicit';\n",
      "src/dir-json.js": "import './sub/';\n",
      "root-dir-json.js": "import './';\n",
      "src/empty-dir-importer.js": "import './empty-dir';\n",
      "src/data.json": '{"ok":true}\n',
      "src/implicit.json": '{"ok":true}\n',
      "src/sub/index.json": '{"ok":true}\n',
      "index.json": '{"ok":true}\n',
    });
    mkdirSync(join(lTempDir, "src/empty-dir"), { recursive: true });

    const lCached = new Map([
      [
        "src/explicit-json.js",
        {
          source: "src/explicit-json.js",
          checksum: getFileHashSync(join(lTempDir, "src/explicit-json.js")),
          dependencies: [
            {
              module: "./data.json",
              resolved: "./data.json",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/extless-json.js",
        {
          source: "src/extless-json.js",
          checksum: getFileHashSync(join(lTempDir, "src/extless-json.js")),
          dependencies: [
            {
              module: "./implicit",
              resolved: "./implicit",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/dir-json.js",
        {
          source: "src/dir-json.js",
          checksum: getFileHashSync(join(lTempDir, "src/dir-json.js")),
          dependencies: [
            {
              module: "./sub/",
              resolved: "./sub/",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "root-dir-json.js",
        {
          source: "root-dir-json.js",
          checksum: getFileHashSync(join(lTempDir, "root-dir-json.js")),
          dependencies: [
            {
              module: "./",
              resolved: "./",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
      [
        "src/empty-dir-importer.js",
        {
          source: "src/empty-dir-importer.js",
          checksum: getFileHashSync(
            join(lTempDir, "src/empty-dir-importer.js"),
          ),
          dependencies: [
            {
              module: "./empty-dir",
              resolved: "./empty-dir",
              coreModule: false,
              couldNotResolve: true,
            },
          ],
        },
      ],
    ]);

    // None of the newly created .json files are in pInitialSources or pRevisionChanges
    const lDirty = computeDirtySources(
      [
        "src/explicit-json.js",
        "src/extless-json.js",
        "src/dir-json.js",
        "root-dir-json.js",
        "src/empty-dir-importer.js",
      ],
      lCached,
      lTempDir,
      [],
    );

    ok(lDirty.has("src/explicit-json.js"));
    ok(lDirty.has("src/extless-json.js"));
    ok(lDirty.has("src/dir-json.js"));
    ok(lDirty.has("root-dir-json.js"));
    equal(lDirty.has("src/empty-dir-importer.js"), false);
  });

  it("marks importer dirty when an added file shadows a directory with a non-index entry point", () => {
    writeFiles(lTempDir, {
      "src/app.ts": "import './custom-dir';\n",
      "src/bare-importer.ts": "import 'some-pkg';\n",
      "node_modules/some-pkg/index.js": "export const pkg = 1;\n",
      "src/custom-dir/package.json": JSON.stringify({ main: "./entry.ts" }),
      "src/custom-dir/entry.ts": "export const entry = 1;\n",
      "src/custom-dir.ts": "export const shadowed = 2;\n",
    });

    const lCached = new Map([
      [
        "src/app.ts",
        {
          source: "src/app.ts",
          checksum: getFileHashSync(join(lTempDir, "src/app.ts")),
          dependencies: [
            {
              module: "./custom-dir",
              resolved: "src/custom-dir/entry.ts",
              coreModule: false,
              couldNotResolve: false,
            },
          ],
        },
      ],
      [
        "src/bare-importer.ts",
        {
          source: "src/bare-importer.ts",
          checksum: getFileHashSync(join(lTempDir, "src/bare-importer.ts")),
          dependencies: [
            {
              module: "some-pkg",
              resolved: "node_modules/some-pkg/index.js",
              coreModule: false,
              couldNotResolve: false,
            },
          ],
        },
      ],
      [
        "src/custom-dir/entry.ts",
        {
          source: "src/custom-dir/entry.ts",
          checksum: getFileHashSync(join(lTempDir, "src/custom-dir/entry.ts")),
          dependencies: [],
        },
      ],
    ]);

    const lDirty = computeDirtySources(
      [
        "src/app.ts",
        "src/bare-importer.ts",
        "src/custom-dir/entry.ts",
        "src/custom-dir.ts",
      ],
      lCached,
      lTempDir,
      [],
    );

    ok(lDirty.has("src/custom-dir.ts"));
    ok(lDirty.has("src/app.ts"));
    equal(lDirty.has("src/bare-importer.ts"), false);
  });

  it("extract() serves clean modules via getReusableModule without re-parsing and re-extracts dirty modules", async () => {
    const lRealTempDir = realpathSync(lTempDir);
    writeFiles(lRealTempDir, {
      "src/clean.js": "import './real-dep.js';\nexport const clean = 1;\n",
      "src/dirty.js": "import './real-dep.js';\nexport const dirty = 1;\n",
      "src/real-dep.js": "export const dep = 1;\n",
    });

    const lPrevCwd = process.cwd();
    const lReusedLookups = [];
    const lSyntheticDep = {
      module: "./from-cache.js",
      resolved: "src/from-cache.js",
      coreModule: false,
      followable: false,
      couldNotResolve: false,
      dependencyTypes: ["local"],
      dynamic: false,
      exoticallyRequired: false,
      moduleSystem: "es6",
    };
    const lInstrumentedCache = {
      getDirtySources() {
        return new Set(["src/dirty.js"]);
      },
      getReusableModule(pFileName) {
        lReusedLookups.push(pFileName);
        if (pFileName === "src/clean.js") {
          return {
            dependencies: [lSyntheticDep],
            experimentalStats: { size: 777, topLevelStatementCount: 9 },
          };
        }
        return null;
      },
    };

    try {
      process.chdir(lRealTempDir);
      const lCruiseOptions = normalizeCruiseOptions(
        { experimentalStats: true },
        ["src"],
      );
      const lResolveOptions = await normalizeResolveOptions(
        { bustTheCache: true },
        lCruiseOptions,
      );
      const lModules = extract(
        ["src"],
        lCruiseOptions,
        lResolveOptions,
        {},
        lInstrumentedCache,
      );

      // Clean module was served directly from incremental cache (not re-parsed from disk)
      ok(lReusedLookups.includes("src/clean.js"));
      equal(lReusedLookups.includes("src/dirty.js"), false);

      const lCleanMod = lModules.find((pM) => pM.source === "src/clean.js");
      deepEqual(
        lCleanMod.dependencies.map((pD) => pD.resolved),
        ["src/from-cache.js"],
      );
      deepEqual(lCleanMod.experimentalStats, {
        size: 777,
        topLevelStatementCount: 9,
      });

      // Dirty module was re-extracted from disk
      const lDirtyMod = lModules.find((pM) => pM.source === "src/dirty.js");
      deepEqual(
        lDirtyMod.dependencies.map((pD) => pD.resolved),
        ["src/real-dep.js"],
      );
    } finally {
      process.chdir(lPrevCwd);
    }
  });
});
