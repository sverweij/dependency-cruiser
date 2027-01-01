/**
 * Generates a synthetic, deterministic code base for performance measurements.
 *
 * Modules are numbered; regular dependencies only point from a higher to a lower
 * number, so the only cycles are the explicitly constructed clusters. That keeps
 * the size of cycle clusters (which dominates run time) under control.
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { createRandom } from "../random.mjs";
import rules from "./rules.cjs";

const PACKAGE_SIZE = 1000;
const FOLDER_SIZE = 50;
const NPM_PACKAGES = 20;
export const SHARED_MODULES = 200;
export const LEGACY_MODULES = 20;

/**
 * @typedef {object} ICorpusParameters
 * @property {number} seed
 * @property {number} modules - number of source modules
 * @property {number} dependencies - average number of dependencies per module
 * @property {number} medianLines - median number of lines per module
 * @property {[number, number][]} clusters - [cluster size, number of clusters]
 */

// ~90% typescript, ~10% javascript
function getExtension(pIndex) {
  const lBucket = (pIndex * 7) % 100;

  if (lBucket < 4) {
    return ".js";
  }
  if (lBucket < 7) {
    return ".mjs";
  }
  if (lBucket < 10) {
    return ".cjs";
  }
  return lBucket < 15 ? ".tsx" : ".ts";
}

// `import type` only exists in typescript
const getTypeOnlyImporters = (pClusterEdges) =>
  new Set(
    [...pClusterEdges]
      .filter(([, pEdges]) => pEdges.some(({ typeOnly }) => typeOnly))
      .map(([pFrom]) => pFrom),
  );

function getPath(pIndex, pModules, pTypeScriptOnly) {
  if (pIndex < SHARED_MODULES) {
    return pIndex === 0
      ? "src/shared/logger.ts"
      : `src/shared/util${pIndex}.ts`;
  }
  if (pIndex >= pModules - LEGACY_MODULES) {
    return `src/legacy/old${pIndex}.ts`;
  }
  const lExtension = pTypeScriptOnly.has(pIndex) ? ".ts" : getExtension(pIndex);
  const lPackage = String(Math.floor(pIndex / PACKAGE_SIZE)).padStart(2, "0");
  const lFolder = String(
    Math.floor((pIndex % PACKAGE_SIZE) / FOLDER_SIZE),
  ).padStart(2, "0");
  const lName =
    lExtension === ".ts" && pIndex % 97 === 0
      ? `m${pIndex}Controller`
      : `m${pIndex}`;

  return `src/pkg${lPackage}/f${lFolder}/${lName}${lExtension}`;
}

function getSpecifier(pFrom, pTo) {
  if (pTo.startsWith("src/shared/") && /[.]tsx?$/.test(pFrom)) {
    return `@shared/${posix.basename(pTo, ".ts")}`;
  }
  const lRelative = posix.relative(posix.dirname(pFrom), pTo);
  const lPath = lRelative.startsWith(".") ? lRelative : `./${lRelative}`;

  // extension less for typescript, explicit for javascript
  return lPath.replace(/[.]tsx?$/, "");
}

function renderDependency(pFrom, pDependency, pOrdinal) {
  const { specifier, typeOnly, dynamic } = pDependency;
  const lName = `d${pOrdinal}`;

  if (pFrom.endsWith(".cjs")) {
    return `const ${lName} = require("${specifier}");`;
  }
  if (dynamic) {
    return `export const ${lName} = () => import("${specifier}");`;
  }
  if (typeOnly && /[.]tsx?$/.test(pFrom)) {
    return `import type * as ${lName} from "${specifier}";\nexport type U${pOrdinal} = typeof ${lName};`;
  }
  return `import * as ${lName} from "${specifier}";\nexport const u${pOrdinal} = ${lName};`;
}

function renderBody(pPath, pIndex, pLines) {
  const lIsTypeScript = /[.]tsx?$/.test(pPath);
  const lType = (pType) => (lIsTypeScript ? pType : "");
  const lExport = pPath.endsWith(".cjs") ? "" : "export ";
  const lBlocks = [];

  if (lIsTypeScript) {
    lBlocks.push(
      `export interface IThing${pIndex} {\n  id: number;\n  name: string;\n}`,
    );
  }
  if (pPath.endsWith(".tsx")) {
    lBlocks.push(
      `export const View${pIndex} = () => <div className="v">${pIndex}</div>;`,
    );
  }
  for (let lBlock = 0; lBlock < Math.ceil(pLines / 8); lBlock++) {
    lBlocks.push(
      `${lExport}function compute${lBlock}(pValues${lType(": number[]")})${lType(": number")} {
  const lOffset = ${pIndex + lBlock};
  return pValues
    .map((pValue) => pValue * lOffset)
    .filter((pValue) => pValue % ${lBlock + 2} === 0)
    .reduce((pSum, pValue) => pSum + pValue, 0);
}`,
    );
  }
  return lBlocks.join("\n\n");
}

// log normal distribution (Box-Muller), so there's a long tail of big files
function getLineCount(pRandom, pMedian) {
  const lNormal =
    Math.sqrt(-2 * Math.log(1 - pRandom())) * Math.cos(2 * Math.PI * pRandom());

  return Math.min(
    pMedian * 15,
    Math.max(8, Math.round(pMedian * Math.exp(0.8 * lNormal))),
  );
}

/**
 * @returns {Map<number, {to: number, typeOnly: boolean}[]>} edges forming
 *          cycle clusters of exactly the requested sizes
 */
function getClusterEdges(pParameters, pRandom) {
  const lEdges = new Map();
  const lSizes = pParameters.clusters.flatMap(([pSize, pCount]) =>
    Array.from({ length: pCount }, () => pSize),
  );
  const lAvailable = pParameters.modules - SHARED_MODULES - LEGACY_MODULES;
  const lClustered = lSizes.reduce((pTotal, pSize) => pTotal + pSize, 0);
  // spread the clusters evenly over the modules
  const lGap = Math.floor(
    (lAvailable - lClustered) / Math.max(1, lSizes.length),
  );
  const addEdge = (pFrom, pTo, pTypeOnly = false) => {
    const lList = lEdges.get(pFrom) ?? [];
    lList.push({ to: pTo, typeOnly: pTypeOnly });
    lEdges.set(pFrom, lList);
  };
  let lStart = SHARED_MODULES;

  if (lGap < 0) {
    throw new Error("Cycle clusters don't fit in the requested module count");
  }
  for (const [lNumber, lSize] of lSizes.entries()) {
    for (let lOffset = 1; lOffset < lSize; lOffset++) {
      addEdge(lStart + lOffset, lStart + lOffset - 1);
    }
    // closing the ring. One in three is type only: a build time only cycle
    addEdge(lStart, lStart + lSize - 1, lNumber % 3 === 0);
    for (let lChord = 0; lChord < Math.floor(lSize / 5); lChord++) {
      const lFrom = lStart + 1 + Math.floor(pRandom() * (lSize - 1));
      addEdge(lFrom, lStart + Math.floor(pRandom() * (lFrom - lStart)));
    }
    lStart += lSize + lGap;
  }
  return lEdges;
}

// every 89th module (and the first) is a leaf; those not depended upon are orphans
const isOrphan = (pIndex) => pIndex !== 0 && pIndex % 89 === 0;

function pickTarget(pIndex, pRandom) {
  const lRoll = pRandom();

  // regularly something shared, sometimes far away, mostly close by
  if (lRoll > 0.88) {
    return Math.floor(pRandom() * Math.min(pIndex, SHARED_MODULES));
  }
  if (lRoll > 0.75) {
    return Math.floor(pRandom() * pIndex);
  }
  return Math.max(0, pIndex - 1 - Math.floor(pRandom() * 120));
}

function getSpecialSpecifiers(pIndex, pRandom) {
  const lSpecifiers = [];

  if (pRandom() < 0.25) {
    lSpecifiers.push(`lib-${Math.floor(pRandom() * NPM_PACKAGES)}`);
  }
  if (pRandom() < 0.1) {
    lSpecifiers.push("node:path");
  }
  if (pIndex % 211 === 0) {
    lSpecifiers.push("./does-not-exist");
  }
  if (pIndex % 503 === 0) {
    lSpecifiers.push("punycode");
  }
  if (pIndex % 701 === 0) {
    lSpecifiers.push("not-in-package-json");
  }
  return lSpecifiers;
}

function getDependencies(pIndex, pContext) {
  const { parameters, random, paths, clusterEdges } = pContext;
  const lFrom = paths[pIndex];
  const lDependencies = new Map();
  const lAdd = (pSpecifier, pAttributes = {}) => {
    if (!lDependencies.has(pSpecifier)) {
      lDependencies.set(pSpecifier, {
        specifier: pSpecifier,
        ...pAttributes,
      });
    }
  };

  for (const { to, typeOnly } of clusterEdges.get(pIndex) ?? []) {
    lAdd(getSpecifier(lFrom, paths[to]), { typeOnly });
  }
  if (pIndex === 0 || isOrphan(pIndex)) {
    return [...lDependencies.values()];
  }
  const lCountSample = random() * 2 * parameters.dependencies;
  const lCount = Math.floor(lCountSample + random());

  for (let lNumber = 0; lNumber < lCount; lNumber++) {
    const lTarget = pickTarget(pIndex, random);
    if (!isOrphan(lTarget)) {
      lAdd(getSpecifier(lFrom, paths[lTarget]), {
        typeOnly: random() < 0.15,
        dynamic: random() < 0.03,
      });
    }
  }
  for (const lSpecifier of getSpecialSpecifiers(pIndex, random)) {
    lAdd(lSpecifier);
  }
  // some, but not all, controllers use the logger
  if (lFrom.endsWith("Controller.ts") && pIndex % 2 === 0) {
    lAdd(getSpecifier(lFrom, paths[0]));
  }
  return [...lDependencies.values()];
}

function addSupportFiles(pFiles, pPaths) {
  const lDependencies = {};

  for (let lNumber = 0; lNumber < NPM_PACKAGES; lNumber++) {
    lDependencies[`lib-${lNumber}`] = "1.0.0";
  }
  for (const lName of [...Object.keys(lDependencies), "not-in-package-json"]) {
    pFiles.set(
      `node_modules/${lName}/package.json`,
      `{ "name": "${lName}", "version": "1.0.0", "main": "index.js" }\n`,
    );
    pFiles.set(`node_modules/${lName}/index.js`, "module.exports = {};\n");
  }

  // the entry point reaches a lot, including a few legacy modules it shouldn't
  const lEntries = pPaths.filter((pPath, pIndex) =>
    pPath.startsWith("src/legacy/")
      ? pIndex % 5 === 0
      : pIndex % FOLDER_SIZE === FOLDER_SIZE - 1,
  );
  pFiles.set(
    "src/app/main.ts",
    `${lEntries
      .map((pPath) => `import "${getSpecifier("src/app/main.ts", pPath)}";`)
      .join("\n")}\n`,
  );
  pFiles.set(
    "package.json",
    `${JSON.stringify({ name: "perf-corpus", dependencies: lDependencies }, null, 2)}\n`,
  );
  pFiles.set(
    "tsconfig.json",
    `${JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          jsx: "preserve",
          paths: { "@shared/*": ["./src/shared/*"] },
        },
      },
      null,
      2,
    )}\n`,
  );
  pFiles.set(".dependency-cruiser.json", `${JSON.stringify(rules, null, 2)}\n`);
}

/**
 * @param {ICorpusParameters} pParameters
 * @returns {Map<string, string>} file name -> content
 */
export function buildCorpus(pParameters) {
  const lRandom = createRandom(pParameters.seed);
  const lClusterEdges = getClusterEdges(pParameters, lRandom);
  const lTypeScriptOnly = getTypeOnlyImporters(lClusterEdges);
  const lPaths = Array.from({ length: pParameters.modules }, (_, pIndex) =>
    getPath(pIndex, pParameters.modules, lTypeScriptOnly),
  );
  const lContext = {
    parameters: pParameters,
    random: lRandom,
    paths: lPaths,
    clusterEdges: lClusterEdges,
  };
  const lFiles = new Map();

  for (const [lIndex, lPath] of lPaths.entries()) {
    const lImports = getDependencies(lIndex, lContext).map(
      (pDependency, pOrdinal) => renderDependency(lPath, pDependency, pOrdinal),
    );
    const lBody = renderBody(
      lPath,
      lIndex,
      getLineCount(lRandom, pParameters.medianLines),
    );
    lFiles.set(lPath, `${lImports.join("\n")}\n\n${lBody}\n`);
  }
  addSupportFiles(lFiles, lPaths);
  return lFiles;
}

/**
 * @param {Map<string, string>} pFiles
 * @returns {string} hash over all names and contents
 */
export function hashCorpus(pFiles) {
  const lHash = createHash("sha256");

  for (const lName of [...pFiles.keys()].sort()) {
    lHash.update(`${lName}\0${pFiles.get(lName)}\0`);
  }
  return lHash.digest("hex");
}

/**
 * @param {Map<string, string>} pFiles
 * @param {string} pDirectory - gets removed first
 */
export function writeCorpus(pFiles, pDirectory) {
  rmSync(pDirectory, { recursive: true, force: true });
  for (const [lName, lContent] of pFiles) {
    const lFullName = join(pDirectory, lName);
    mkdirSync(dirname(lFullName), { recursive: true });
    writeFileSync(lFullName, lContent);
  }
}
