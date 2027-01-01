/** Rule set of the synthetic performance corpus */
module.exports = {
  forbidden: [
    {
      name: "no-runtime-circular",
      severity: "warn",
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ["type-only"] } },
    },
    {
      name: "no-circular",
      severity: "info",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      severity: "warn",
      from: { orphan: true },
      to: {},
    },
    {
      name: "not-reachable-from-main",
      severity: "warn",
      from: { path: "^src/app/main[.]ts$" },
      to: { path: "^src/pkg00/", reachable: false },
    },
    {
      name: "no-legacy-reachable-from-main",
      severity: "warn",
      from: { path: "^src/app/main[.]ts$" },
      to: { path: "^src/legacy/", reachable: true },
    },
    {
      name: "shared-should-be-used",
      severity: "warn",
      module: { path: "^src/shared/", numberOfDependentsLessThan: 2 },
      from: {},
    },
    {
      name: "not-too-many-dependents",
      severity: "info",
      module: { path: "^src/shared/", numberOfDependentsMoreThan: 60 },
      from: {},
    },
    {
      name: "not-to-more-unstable",
      severity: "info",
      from: { path: "^src/pkg01/" },
      to: { moreUnstable: true },
    },
    {
      name: "folder-not-to-more-unstable",
      severity: "info",
      scope: "folder",
      from: { path: "^src/pkg0[2-4]" },
      to: { moreUnstable: true },
    },
    {
      name: "not-to-unresolvable",
      severity: "warn",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-deprecated-core",
      severity: "warn",
      from: {},
      to: { dependencyTypes: ["core"], path: "^punycode$" },
    },
    {
      name: "no-non-package-json",
      severity: "warn",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg"] },
    },
  ],
  required: [
    {
      name: "controllers-must-log",
      severity: "warn",
      module: { path: "Controller[.]ts$" },
      to: { path: "^src/shared/logger[.]ts$" },
    },
  ],
  options: {
    tsPreCompilationDeps: "specify",
    tsConfig: { fileName: "tsconfig.json" },
    combinedDependencies: false,
    metrics: true,
    doNotFollow: { path: "node_modules" },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".d.ts"],
    },
    progress: { maximumLevel: 60 },
  },
};
