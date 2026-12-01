export default class ModuleGraphWithDependencySet {
  /** @type {Map<string, string[]>} */
  #dependentsByTarget;
  /**
   * Creates a module graph optimized for querying dependents
   * @class
   * @param {import("../../types/dependency-cruiser.mjs").IModule[]} pModules
   */
  constructor(pModules) {
    this.#dependentsByTarget = new Map();
    for (const lModule of pModules) {
      const lSeenTargets = new Set();
      for (const lDependency of lModule.dependencies) {
        if (!lSeenTargets.has(lDependency.resolved)) {
          lSeenTargets.add(lDependency.resolved);
          let lDependents = this.#dependentsByTarget.get(lDependency.resolved);
          if (!lDependents) {
            lDependents = [];
            this.#dependentsByTarget.set(lDependency.resolved, lDependents);
          }
          lDependents.push(lModule.source);
        }
      }
    }
  }

  /**
   * Returns true if the given module has dependents in the graph, false otherwise
   *
   * @param {import("../../types/dependency-cruiser.mjs").IModule} pModule
   * @returns {boolean}
   */
  moduleHasDependents(pModule) {
    return this.#dependentsByTarget.has(pModule.source);
  }

  /**
   * Returns an array of module source paths that depend on the given module
   *
   * @param {import("../../types/dependency-cruiser.mjs").IModule} pModule
   * @returns {Array<string>}
   */
  getDependents(pModule) {
    return (this.#dependentsByTarget.get(pModule.source) ?? []).slice();
  }
}
