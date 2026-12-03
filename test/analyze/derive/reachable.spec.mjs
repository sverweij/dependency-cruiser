import { deepEqual } from "node:assert/strict";
import normalize from "#main/rule-set/normalize.mjs";
import addReachability from "#analyze/derive/reachable.mjs";
import clearExtractCaches from "#extract/clear-caches.mjs";

const GRAPH = [
  {
    source: "./src/index.js",
    dependencies: [
      {
        resolved: "./src/intermediate.js",
      },
    ],
  },
  {
    source: "./src/intermediate.js",
    dependencies: [
      {
        resolved: "./src/index.js",
      },
      {
        resolved: "./src/hajoo.js",
      },
    ],
  },
  {
    source: "./src/hajoo.js",
    dependencies: [],
  },
];

const GRAPH_TWO = [
  {
    source: "./src/index.js",
    dependencies: [
      {
        resolved: "./src/intermediate.js",
      },
      {
        resolved: "./src/hajee.js",
      },
    ],
  },
  {
    source: "./src/intermediate.js",
    dependencies: [
      {
        resolved: "./src/index.js",
      },
      {
        resolved: "./src/hajoo.js",
      },
    ],
  },
  {
    source: "./src/hajoo.js",
    dependencies: [],
  },
  {
    source: "./src/hajee.js",
    dependencies: [],
  },
];

const ANNOTATED_GRAPH_FOR_HAJOO = [
  {
    source: "./src/index.js",
    reachable: [
      {
        asDefinedInRule: "unnamed",
        matchedFrom: "./src/hajoo.js",
        value: false,
      },
    ],
    dependencies: [
      {
        resolved: "./src/intermediate.js",
      },
    ],
  },
  {
    source: "./src/intermediate.js",
    reachable: [
      {
        asDefinedInRule: "unnamed",
        matchedFrom: "./src/hajoo.js",
        value: false,
      },
    ],
    dependencies: [
      {
        resolved: "./src/index.js",
      },
      {
        resolved: "./src/hajoo.js",
      },
    ],
  },
  {
    source: "./src/hajoo.js",
    dependencies: [],
  },
];

describe("[U] analyze/derive/reachable/index - reachability detection", () => {
  beforeEach(() => {
    clearExtractCaches();
  });
  it("does not explode when passed an empty graph & an empty rule set", () => {
    deepEqual(addReachability([], normalize({})), []);
  });

  it("returns the input graph when passed an empty rule set", () => {
    deepEqual(addReachability(GRAPH, normalize({})), GRAPH);
  });

  it("returns the input graph when passed a rule set with only a rul that doesn't have a 'from' or a 'module'", () => {
    deepEqual(
      addReachability(
        GRAPH,
        normalize({ required: [{ thing: {}, to: { reachable: true } }] }),
      ),
      GRAPH,
    );
  });

  it('returns the reachability annotated graph when a rule set with forbidden "reachable" in it (forbidden rule)', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      forbidden: [
        {
          from: { path: "src/hajoo\\.js" },
          to: { reachable: false },
        },
      ],
    };

    deepEqual(
      addReachability(GRAPH, normalize(lForbiddenReachabilityRuleSetHajoo)),
      ANNOTATED_GRAPH_FOR_HAJOO,
    );
  });

  it('returns the reachability annotated graph when a rule set with allowed "reachable" in it (with a rule name)', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      allowed: [
        {
          from: { path: "src/[^.]+[.]js" },
          to: { path: "./src/hajoo[.]js$", reachable: true },
        },
      ],
    };
    const lExpected = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "not-in-allowed",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [
                  { name: "./src/intermediate.js", dependencyTypes: [] },
                  { name: "./src/hajoo.js", dependencyTypes: [] },
                ],
              },
            ],
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "not-in-allowed",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [{ name: "./src/hajoo.js", dependencyTypes: [] }],
              },
            ],
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            matchedFrom: "./src/index.js",
            asDefinedInRule: "not-in-allowed",
          },
        ],
      },
    ];
    deepEqual(
      addReachability(GRAPH, normalize(lForbiddenReachabilityRuleSetHajoo)),
      lExpected,
    );
  });

  it('returns the reachability annotated graph when a rule set with allowed "reachable" in it (without a rule name)', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      allowed: [
        {
          from: { path: "src/[^.]+\\.js" },
          to: { path: "./src/hajoo\\.js$", reachable: true },
        },
      ],
    };
    const lExpected = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "not-in-allowed",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [
                  { name: "./src/intermediate.js", dependencyTypes: [] },
                  { name: "./src/hajoo.js", dependencyTypes: [] },
                ],
              },
            ],
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "not-in-allowed",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [{ name: "./src/hajoo.js", dependencyTypes: [] }],
              },
            ],
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            matchedFrom: "./src/index.js",
            asDefinedInRule: "not-in-allowed",
          },
        ],
      },
    ];
    deepEqual(
      addReachability(GRAPH, normalize(lForbiddenReachabilityRuleSetHajoo)),
      lExpected,
    );
  });

  it('returns the reachability annotated graph when a rule set with allowed "reachable" in it ("required" rules)', () => {
    const lRequiredReachabilityRuleSetHajoo = {
      required: [
        {
          name: "must-reach-hajoo-somehow",
          module: { path: "src/[^.]+[.]js" },
          to: { path: "./src/hajoo[.]js$", reachable: true },
        },
      ],
    };
    const lExpected = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "must-reach-hajoo-somehow",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [
                  { name: "./src/intermediate.js", dependencyTypes: [] },
                  { name: "./src/hajoo.js", dependencyTypes: [] },
                ],
              },
            ],
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "must-reach-hajoo-somehow",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [{ name: "./src/hajoo.js", dependencyTypes: [] }],
              },
            ],
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            matchedFrom: "./src/index.js",
            asDefinedInRule: "must-reach-hajoo-somehow",
          },
        ],
      },
    ];
    const lNormalizedGraph = normalize(lRequiredReachabilityRuleSetHajoo);
    const lResult = addReachability(GRAPH, lNormalizedGraph);
    deepEqual(lResult, lExpected);
  });

  it('returns the reachability annotated graph when a rule set with allowed "reachable" in it (without a rule name - multiple matches)', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      allowed: [
        {
          from: { path: "src/[^.]+\\.js" },
          to: { path: "./src/haj[^.]+\\.js$", reachable: true },
        },
      ],
    };
    const lExpected = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
          {
            resolved: "./src/hajee.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "not-in-allowed",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [
                  { name: "./src/intermediate.js", dependencyTypes: [] },
                  { name: "./src/hajoo.js", dependencyTypes: [] },
                ],
              },
              {
                source: "./src/hajee.js",
                via: [{ name: "./src/hajee.js", dependencyTypes: [] }],
              },
            ],
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
        reaches: [
          {
            asDefinedInRule: "not-in-allowed",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [{ name: "./src/hajoo.js", dependencyTypes: [] }],
              },
              {
                source: "./src/hajee.js",
                via: [
                  { name: "./src/index.js", dependencyTypes: [] },
                  { name: "./src/hajee.js", dependencyTypes: [] },
                ],
              },
            ],
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            matchedFrom: "./src/index.js",
            asDefinedInRule: "not-in-allowed",
          },
        ],
      },
      {
        source: "./src/hajee.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            matchedFrom: "./src/index.js",
            asDefinedInRule: "not-in-allowed",
          },
        ],
      },
    ];
    deepEqual(
      addReachability(GRAPH_TWO, normalize(lForbiddenReachabilityRuleSetHajoo)),
      lExpected,
    );
  });

  it('returns the reachability annotated graph when passed a rule set with forbidden "reachable" in it (and a pathNot from)', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      forbidden: [
        {
          from: { pathNot: "intermediate|index" },
          to: { reachable: false },
        },
      ],
    };

    deepEqual(
      addReachability(GRAPH, normalize(lForbiddenReachabilityRuleSetHajoo)),
      ANNOTATED_GRAPH_FOR_HAJOO,
    );
  });

  it('returns the reachability annotated graph when with forbidden "reachable" in it that has a pathNot', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      forbidden: [
        {
          from: { path: "src/hajoo\\.js" },
          to: { pathNot: "intermediate", reachable: false },
        },
      ],
    };
    const lAnnotatedGraphForHajooNoIntermediate = [
      {
        source: "./src/index.js",
        reachable: [
          {
            asDefinedInRule: "unnamed",
            matchedFrom: "./src/hajoo.js",
            value: false,
          },
        ],
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
      },
    ];

    deepEqual(
      addReachability(GRAPH, normalize(lForbiddenReachabilityRuleSetHajoo)),
      lAnnotatedGraphForHajooNoIntermediate,
    );
  });

  it('returns the reachability annotated graph when with forbidden "reachable" in it that has a path', () => {
    const lForbiddenReachabilityRuleSetHajoo = {
      forbidden: [
        {
          from: { path: "src/hajoo\\.js" },
          to: { path: "intermediate", reachable: false },
        },
      ],
    };
    const lAnnotatedGraphForHajooNoIntermediate = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        reachable: [
          {
            asDefinedInRule: "unnamed",
            matchedFrom: "./src/hajoo.js",
            value: false,
          },
        ],
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
      },
    ];

    deepEqual(
      addReachability(GRAPH, normalize(lForbiddenReachabilityRuleSetHajoo)),
      lAnnotatedGraphForHajooNoIntermediate,
    );
  });

  it("clubs together reachability from the same rule", () => {
    const lSourceGraph = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
      },
      {
        source: "./test/hajoo.spec.js",
        dependencies: [
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./test/index.spec.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
        ],
      },
    ];
    const lPoorMansTestCoverageRule = {
      forbidden: [
        {
          name: "not-unreachable-by-test",
          from: {
            path: "\\.spec\\.js$",
          },
          to: {
            path: "src",
            reachable: false,
          },
        },
      ],
    };
    const lResultGraph = [
      {
        source: "./src/index.js",
        reachable: [
          {
            asDefinedInRule: "not-unreachable-by-test",
            matchedFrom: "./test/hajoo.spec.js",
            value: true,
          },
        ],
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        reachable: [
          {
            asDefinedInRule: "not-unreachable-by-test",
            matchedFrom: "./test/hajoo.spec.js",
            value: true,
          },
        ],
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        reachable: [
          {
            asDefinedInRule: "not-unreachable-by-test",
            matchedFrom: "./test/hajoo.spec.js",
            value: true,
          },
        ],
        dependencies: [],
      },
      {
        source: "./test/hajoo.spec.js",
        dependencies: [
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./test/index.spec.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
        ],
      },
    ];

    deepEqual(
      addReachability(lSourceGraph, normalize(lPoorMansTestCoverageRule)),
      lResultGraph,
    );
  });

  it("leaves reachability on the same object, but from the another rule alone", () => {
    const lSourceGraph = [
      {
        source: "./src/index.js",
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
      },
      {
        source: "./test/hajoo.spec.js",
        dependencies: [
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./test/index.spec.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
        ],
      },
    ];
    const lTwoDifferentRules = {
      forbidden: [
        {
          name: "not-unreachable-by-test",
          from: {
            path: "\\.spec\\.js$",
          },
          to: {
            path: "src",
            reachable: false,
          },
        },
        {
          name: "not-reachable-from-index",
          from: {
            path: "\\./src/index\\.js$",
          },
          to: {
            path: "\\./src/hajoo\\.js$",
            reachable: false,
          },
        },
      ],
    };
    const lResultGraph = [
      {
        source: "./src/index.js",
        reachable: [
          {
            asDefinedInRule: "not-unreachable-by-test",
            matchedFrom: "./test/hajoo.spec.js",
            value: true,
          },
        ],
        dependencies: [
          {
            resolved: "./src/intermediate.js",
          },
        ],
      },
      {
        source: "./src/intermediate.js",
        reachable: [
          {
            asDefinedInRule: "not-unreachable-by-test",
            matchedFrom: "./test/hajoo.spec.js",
            value: true,
          },
        ],
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        reachable: [
          {
            asDefinedInRule: "not-unreachable-by-test",
            matchedFrom: "./test/hajoo.spec.js",
            value: true,
          },
          {
            asDefinedInRule: "not-reachable-from-index",
            matchedFrom: "./src/index.js",
            value: true,
          },
        ],
        dependencies: [],
      },
      {
        source: "./test/hajoo.spec.js",
        dependencies: [
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./test/index.spec.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
        ],
      },
    ];

    deepEqual(
      addReachability(lSourceGraph, normalize(lTwoDifferentRules)),
      lResultGraph,
    );
  });

  it("leaves reaches on the same object, but from the another rule alone", () => {
    const lSourceGraph = [
      {
        source: "./src/index.js",
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
          {
            resolved: "./src/hajoo.js",
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
      },
      {
        source: "./test/index.spec.js",
        dependencies: [
          {
            resolved: "./src/index.js",
          },
        ],
      },
    ];
    const lTwoDifferentRules = {
      forbidden: [
        {
          name: "dont-touch-index",
          from: {
            path: "intermediate\\.js$",
          },
          to: {
            path: "\\./src/index\\.js$",
            reachable: true,
          },
        },
        {
          name: "dont-touch-hajoo",
          from: {
            path: "intermediate\\.js$",
          },
          to: {
            path: "\\./src/hajoo\\.js$",
            reachable: true,
          },
        },
      ],
    };
    const lResultGraph = [
      {
        source: "./src/index.js",
      },
      {
        source: "./src/intermediate.js",
        dependencies: [
          { resolved: "./src/index.js" },
          { resolved: "./src/hajoo.js" },
        ],
        reaches: [
          {
            asDefinedInRule: "dont-touch-index",
            modules: [
              {
                source: "./src/index.js",
                via: [{ name: "./src/index.js", dependencyTypes: [] }],
              },
            ],
          },
          {
            asDefinedInRule: "dont-touch-hajoo",
            modules: [
              {
                source: "./src/hajoo.js",
                via: [{ name: "./src/hajoo.js", dependencyTypes: [] }],
              },
            ],
          },
        ],
      },
      {
        source: "./src/hajoo.js",
        dependencies: [],
      },
      {
        source: "./test/index.spec.js",
        dependencies: [{ resolved: "./src/index.js" }],
      },
    ];
    deepEqual(
      addReachability(lSourceGraph, normalize(lTwoDifferentRules)),
      lResultGraph,
    );
  });

  it("correctly processes capture groups", () => {
    const lRuleSetWithCaptureGroup = {
      forbidden: [
        {
          name: "with-a-capture-group",
          from: {
            path: "^src/([^/]+)/index\\.js$",
          },
          to: {
            path: "^src/$1",
            reachable: false,
          },
        },
      ],
    };
    const lDependencyGraph = [
      {
        source: "src/foo/index.js",
        dependencies: [{ resolved: "src/foo/quux/huey.js" }],
      },
      {
        source: "src/foo/quux/huey.js",
        dependencies: [{ resolved: "src/foo/quux/louie.js" }],
      },
      {
        source: "src/foo/quux/louie.js",
        dependencies: [{ resolved: "src/foo/quux/dewey.js" }],
      },
      {
        source: "src/foo/quux/dewey.js",
        dependencies: [],
      },
      {
        source: "src/foo/quux/not-reachable-from-foo-index.js",
        dependencies: [],
      },
      {
        source: "src/bar/index.js",
        dependencies: [{ resolved: "src/bar/ister.js" }],
      },
      {
        source: "src/bar/ister.js",
        dependencies: [
          { resolved: "src/bar/stool.js" },
          { resolved: "src/bar/iton.js" },
        ],
      },
      {
        source: "src/bar/stool.js",
        dependencies: [],
      },
      {
        source: "src/bar/iton.js",
        dependencies: [],
      },
      {
        source: "src/bar/none.js",
        dependencies: [],
      },
      {
        source: "src/baz/index.js",
        dependencies: [],
      },
    ];
    const lExpectedGraph = [
      {
        source: "src/foo/index.js",
        dependencies: [
          {
            resolved: "src/foo/quux/huey.js",
          },
        ],
      },
      {
        source: "src/foo/quux/huey.js",
        dependencies: [
          {
            resolved: "src/foo/quux/louie.js",
          },
        ],
        reachable: [
          {
            value: true,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/foo/index.js",
          },
        ],
      },
      {
        source: "src/foo/quux/louie.js",
        dependencies: [
          {
            resolved: "src/foo/quux/dewey.js",
          },
        ],
        reachable: [
          {
            value: true,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/foo/index.js",
          },
        ],
      },
      {
        source: "src/foo/quux/dewey.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/foo/index.js",
          },
        ],
      },
      {
        source: "src/foo/quux/not-reachable-from-foo-index.js",
        dependencies: [],
        reachable: [
          {
            value: false,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/foo/index.js",
          },
        ],
      },
      {
        source: "src/bar/index.js",
        dependencies: [
          {
            resolved: "src/bar/ister.js",
          },
        ],
      },
      {
        source: "src/bar/ister.js",
        dependencies: [
          {
            resolved: "src/bar/stool.js",
          },
          {
            resolved: "src/bar/iton.js",
          },
        ],
        reachable: [
          {
            value: true,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/bar/index.js",
          },
        ],
      },
      {
        source: "src/bar/stool.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/bar/index.js",
          },
        ],
      },
      {
        source: "src/bar/iton.js",
        dependencies: [],
        reachable: [
          {
            value: true,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/bar/index.js",
          },
        ],
      },
      {
        source: "src/bar/none.js",
        dependencies: [],
        reachable: [
          {
            value: false,
            asDefinedInRule: "with-a-capture-group",
            matchedFrom: "src/bar/index.js",
          },
        ],
      },
      {
        source: "src/baz/index.js",
        dependencies: [],
      },
    ];
    deepEqual(
      addReachability(lDependencyGraph, normalize(lRuleSetWithCaptureGroup)),
      lExpectedGraph,
    );
  });

  it("handles capturing-group rules with reachable: true, leaf from-modules, and cross-group edges", () => {
    const lRuleSet = {
      forbidden: [
        {
          name: "no-matching-group-reach",
          from: { path: "^pkg/([^/]+)/" },
          to: { path: "^forbidden/$1/", reachable: true },
        },
        {
          name: "must-reach-matching-group",
          from: { path: "^pkg/([^/]+)/" },
          to: { path: "^target/$1/", reachable: false },
        },
      ],
    };
    const lGraph = [
      {
        source: "pkg/alpha/a.ts",
        dependencies: [
          { resolved: "shared/mid.ts" },
          { resolved: "target/beta/t.ts" },
          { resolved: "dangling/missing.ts" },
        ],
      },
      {
        source: "shared/mid.ts",
        dependencies: [{ resolved: "forbidden/alpha/x.ts" }],
      },
      { source: "forbidden/alpha/x.ts", dependencies: [] },
      { source: "forbidden/beta/y.ts", dependencies: [] },
      { source: "target/alpha/t.ts", dependencies: [] },
      { source: "target/beta/t.ts", dependencies: [] },
      {
        source: "pkg/beta/b.ts",
        dependencies: [{ resolved: "shared/mid.ts" }],
      },
      { source: "pkg/gamma/leaf.ts", dependencies: [] },
    ];

    const lResult = addReachability(lGraph, normalize(lRuleSet));
    const lBySource = new Map(lResult.map((pMod) => [pMod.source, pMod]));

    deepEqual(
      lBySource.get("pkg/alpha/a.ts").reaches[0].modules.map((pM) => pM.source),
      ["forbidden/alpha/x.ts"],
    );
    deepEqual(lBySource.get("pkg/beta/b.ts").reaches, undefined);
    deepEqual(lBySource.get("pkg/gamma/leaf.ts").reaches, undefined);
    // target/beta/t.ts is reachable from pkg/alpha/a.ts, NOT from pkg/beta/b.ts
    deepEqual(lBySource.get("target/beta/t.ts").reachable, [
      {
        asDefinedInRule: "must-reach-matching-group",
        matchedFrom: "pkg/beta/b.ts",
        value: false,
      },
    ]);
    deepEqual(lBySource.get("target/alpha/t.ts").reachable, [
      {
        asDefinedInRule: "must-reach-matching-group",
        matchedFrom: "pkg/alpha/a.ts",
        value: false,
      },
    ]);
  });

  it("merges reachable entries from multiple rules sharing a rule name and handles self-cycles", () => {
    const lRuleSet = {
      allowed: [
        {
          from: { path: "^src/entry-a\\.js$" },
          to: { path: "^src/target\\.js$", reachable: true },
        },
        {
          from: { path: "^src/entry-b\\.js$" },
          to: { path: "^src/target\\.js$", reachable: true },
        },
      ],
      forbidden: [
        {
          name: "no-unreachable-self-cycle",
          from: { path: "^src/cycle-" },
          to: { path: "^src/cycle-", reachable: false },
        },
        {
          name: "single-self-from",
          from: { path: "^src/solo\\.js$" },
          to: { path: "^src/solo\\.js$", reachable: false },
        },
      ],
    };
    const lGraph = [
      { source: "src/entry-a.js", dependencies: [] },
      {
        source: "src/entry-b.js",
        dependencies: [{ resolved: "src/target.js" }],
      },
      { source: "src/target.js", dependencies: [] },
      {
        source: "src/cycle-only.js",
        dependencies: [{ resolved: "src/cycle-helper.js" }],
      },
      {
        source: "src/cycle-helper.js",
        dependencies: [{ resolved: "src/cycle-only.js" }],
      },
      { source: "src/cycle-other.js", dependencies: [] },
      { source: "src/solo.js", dependencies: [{ resolved: "src/solo.js" }] },
    ];

    const lResult = addReachability(lGraph, normalize(lRuleSet));
    const lBySource = new Map(lResult.map((pMod) => [pMod.source, pMod]));

    deepEqual(lBySource.get("src/target.js").reachable, [
      {
        asDefinedInRule: "not-in-allowed",
        matchedFrom: "src/entry-a.js",
        value: true,
      },
    ]);
    // cycle-only reaches itself via cycle-helper, and cycle-helper is also in from
    // so cycle-only IS reachable from cycle-helper (a distinct from module)
    deepEqual(lBySource.get("src/cycle-only.js").reachable, [
      {
        asDefinedInRule: "no-unreachable-self-cycle",
        matchedFrom: "src/cycle-helper.js",
        value: true,
      },
    ]);
    // cycle-other has no incoming edges
    deepEqual(lBySource.get("src/cycle-other.js").reachable, [
      {
        asDefinedInRule: "no-unreachable-self-cycle",
        matchedFrom: "src/cycle-only.js",
        value: false,
      },
    ]);
    // solo only matches itself in from -> no other from module exists
    deepEqual(lBySource.get("src/solo.js").reachable, undefined);
  });

  it("does not count self-only cycles as reachable when no other from-module reaches the node", () => {
    const lRuleSet = {
      forbidden: [
        {
          name: "must-be-reached-by-another-entry",
          from: { path: "^entry/" },
          to: { path: "^entry/", reachable: false },
        },
      ],
    };
    const lGraph = [
      {
        source: "entry/a.js",
        dependencies: [{ resolved: "mid/x.js" }, { resolved: "external/dep" }],
      },
      { source: "mid/x.js", dependencies: [{ resolved: "entry/a.js" }] },
      { source: "entry/b.js", dependencies: [] },
    ];
    const lResult = addReachability(lGraph, normalize(lRuleSet));
    const lBySource = new Map(lResult.map((pMod) => [pMod.source, pMod]));

    // entry/a.js reaches itself via mid/x.js, but entry/b.js does not reach entry/a.js
    deepEqual(lBySource.get("entry/a.js").reachable, [
      {
        asDefinedInRule: "must-be-reached-by-another-entry",
        matchedFrom: "entry/b.js",
        value: false,
      },
    ]);
  });

  it("propagates a second origin through a shared hub already claimed by a shorter self-cycle", () => {
    // Catches single-origin BFS pruning bugs where entry/a.js claims shared/hub.js at
    // depth 1 and would block entry/b.js arriving at depth 2 from proving entry/a.js
    // is reachable from a distinct from-module.
    const lRuleSet = {
      forbidden: [
        {
          name: "must-be-reached-by-another-entry",
          from: { path: "^entry/" },
          to: { path: "^entry/", reachable: false },
        },
      ],
    };
    const lGraph = [
      { source: "entry/a.js", dependencies: [{ resolved: "shared/hub.js" }] },
      { source: "shared/hub.js", dependencies: [{ resolved: "entry/a.js" }] },
      { source: "entry/b.js", dependencies: [{ resolved: "mid/bridge.js" }] },
      {
        source: "mid/bridge.js",
        dependencies: [{ resolved: "shared/hub.js" }],
      },
    ];
    const lResult = addReachability(lGraph, normalize(lRuleSet));
    const lBySource = new Map(lResult.map((pMod) => [pMod.source, pMod]));

    deepEqual(lBySource.get("entry/a.js").reachable, [
      {
        asDefinedInRule: "must-be-reached-by-another-entry",
        matchedFrom: "entry/b.js",
        value: true,
      },
    ]);
    deepEqual(lBySource.get("entry/b.js").reachable, [
      {
        asDefinedInRule: "must-be-reached-by-another-entry",
        matchedFrom: "entry/a.js",
        value: false,
      },
    ]);
  });

  it("handles capturing-group placeholders in to.pathNot only (for both reachable: true and false)", () => {
    // Catches hasCapturingGroups missing to.pathNot placeholders.
    const lRuleSet = {
      forbidden: [
        {
          name: "no-cross-package-reach",
          from: { path: "^pkg/([^/]+)/" },
          to: { path: "^pkg/", pathNot: "^pkg/$1/", reachable: true },
        },
        {
          name: "must-reach-other-package",
          from: { path: "^pkg/([^/]+)/" },
          to: { path: "^pkg/", pathNot: "^pkg/$1/", reachable: false },
        },
      ],
    };
    const lGraph = [
      {
        source: "pkg/alpha/a.js",
        dependencies: [{ resolved: "pkg/alpha/internal.js" }],
      },
      {
        source: "pkg/alpha/internal.js",
        dependencies: [{ resolved: "pkg/beta/b.js" }],
      },
      { source: "pkg/beta/b.js", dependencies: [] },
      { source: "pkg/gamma/c.js", dependencies: [] },
    ];

    const lResult = addReachability(lGraph, normalize(lRuleSet));
    const lBySource = new Map(lResult.map((pMod) => [pMod.source, pMod]));

    deepEqual(
      lBySource
        .get("pkg/alpha/a.js")
        .reaches[0].modules.map((pMod) => pMod.source),
      ["pkg/beta/b.js"],
    );
    deepEqual(lBySource.get("pkg/beta/b.js").reaches, undefined);
    // pkg/beta/b.js is reachable from pkg/alpha/a.js (different group)
    deepEqual(lBySource.get("pkg/beta/b.js").reachable, [
      {
        asDefinedInRule: "must-reach-other-package",
        matchedFrom: "pkg/alpha/a.js",
        value: true,
      },
    ]);
    // pkg/alpha/internal.js is only reachable from pkg/alpha/a.js (same group -> excluded by pathNot)
    deepEqual(lBySource.get("pkg/alpha/internal.js").reachable, [
      {
        asDefinedInRule: "must-reach-other-package",
        matchedFrom: "pkg/beta/b.js",
        value: false,
      },
    ]);
  });

  it("excludes self from reaches in cycles, preserves dependencyTypes in shortest via paths, and does not mutate input", () => {
    const lRuleSet = {
      forbidden: [
        {
          name: "pkg-reaches-pkg",
          from: { path: "^pkg/" },
          to: { path: "^pkg/", reachable: true },
        },
      ],
    };
    const lGraph = [
      {
        source: "pkg/a.js",
        dependencies: [
          { resolved: "pkg/b.js", dependencyTypes: ["local", "import"] },
          { resolved: "pkg/c.js", dependencyTypes: ["local", "type-only"] },
        ],
      },
      {
        source: "pkg/b.js",
        dependencies: [
          { resolved: "pkg/c.js", dependencyTypes: ["local", "require"] },
          { resolved: "pkg/a.js", dependencyTypes: ["local", "import"] },
        ],
      },
      { source: "pkg/c.js", dependencies: [] },
    ];
    const lSnapshot = structuredClone(lGraph);

    const lResult = addReachability(lGraph, normalize(lRuleSet));
    deepEqual(lGraph, lSnapshot);

    const lBySource = new Map(lResult.map((pMod) => [pMod.source, pMod]));
    deepEqual(lBySource.get("pkg/a.js").reaches, [
      {
        asDefinedInRule: "pkg-reaches-pkg",
        modules: [
          {
            source: "pkg/b.js",
            via: [{ name: "pkg/b.js", dependencyTypes: ["local", "import"] }],
          },
          {
            source: "pkg/c.js",
            via: [
              { name: "pkg/c.js", dependencyTypes: ["local", "type-only"] },
            ],
          },
        ],
      },
    ]);
  });

  it("matches brute-force reachability oracle across deterministic random directed graphs and rule kinds", () => {
    function referenceShortestDistance(pGraphBySource, pStart, pTarget) {
      if (pStart === pTarget) {
        return -1;
      }
      const lVisited = new Set([pStart]);
      const lQueue = [[pStart, 0]];
      let lHead = 0;
      while (lHead < lQueue.length) {
        const [lCurrent, lDist] = lQueue[lHead++];
        for (const lDep of pGraphBySource.get(lCurrent)?.dependencies ?? []) {
          if (lDep.resolved === pTarget) {
            return lDist + 1;
          }
          if (!lVisited.has(lDep.resolved)) {
            lVisited.add(lDep.resolved);
            lQueue.push([lDep.resolved, lDist + 1]);
          }
        }
      }
      return -1;
    }

    function isValidEdgePath(pGraphBySource, pStart, pTarget, pVia) {
      if (!Array.isArray(pVia) || pVia.length === 0) {
        return false;
      }
      let lCurrent = pStart;
      for (const lStep of pVia) {
        const lEdges = pGraphBySource.get(lCurrent)?.dependencies ?? [];
        const lMatchesEdge = lEdges.some(
          (pDep) =>
            pDep.resolved === lStep.name &&
            JSON.stringify(pDep.dependencyTypes ?? []) ===
              JSON.stringify(lStep.dependencyTypes),
        );
        if (!lMatchesEdge) {
          return false;
        }
        lCurrent = lStep.name;
      }
      return lCurrent === pTarget;
    }

    function assertReachableRule(
      pMod,
      pRuleName,
      pFromCandidates,
      pGraphBySource,
    ) {
      const lEntry = (pMod.reachable ?? []).find(
        (pItem) => pItem.asDefinedInRule === pRuleName,
      );
      if (pFromCandidates.length === 0) {
        deepEqual(lEntry, undefined);
        return;
      }
      const lExpectedValue = pFromCandidates.some(
        (pFrom) =>
          referenceShortestDistance(pGraphBySource, pFrom, pMod.source) > 0,
      );
      deepEqual(lEntry, {
        asDefinedInRule: pRuleName,
        matchedFrom: pFromCandidates[0],
        value: lExpectedValue,
      });
    }

    function assertModuleParity(pMod, pNames, pGraphBySource) {
      const lBucket = pMod.source.split("/")[0];

      if (lBucket === "renderer") {
        const lExpectedTargets = pNames.filter(
          (pTarget) =>
            pTarget.startsWith("main/") &&
            referenceShortestDistance(pGraphBySource, pMod.source, pTarget) > 0,
        );
        const lEntry = (pMod.reaches ?? []).find(
          (pItem) => pItem.asDefinedInRule === "renderer-cannot-reach-main",
        );
        deepEqual(
          (lEntry?.modules ?? []).map((pItem) => pItem.source),
          lExpectedTargets,
        );
        for (const lReached of lEntry?.modules ?? []) {
          deepEqual(
            isValidEdgePath(
              pGraphBySource,
              pMod.source,
              lReached.source,
              lReached.via,
            ),
            true,
          );
          deepEqual(
            lReached.via.length,
            referenceShortestDistance(
              pGraphBySource,
              pMod.source,
              lReached.source,
            ),
          );
        }
      }

      const lExpectedCross = pNames.filter(
        (pTarget) =>
          !pTarget.startsWith(`${lBucket}/`) &&
          referenceShortestDistance(pGraphBySource, pMod.source, pTarget) > 0,
      );
      const lCrossEntry = (pMod.reaches ?? []).find(
        (pItem) => pItem.asDefinedInRule === "group-no-cross-bucket",
      );
      deepEqual(
        (lCrossEntry?.modules ?? []).map((pItem) => pItem.source),
        lExpectedCross,
      );

      assertReachableRule(
        pMod,
        "group-must-reach-same-bucket",
        pNames.filter(
          (pFrom) => pFrom !== pMod.source && pFrom.startsWith(`${lBucket}/`),
        ),
        pGraphBySource,
      );

      if (lBucket === "renderer" || lBucket === "main") {
        assertReachableRule(
          pMod,
          "any-to-any-unreachable",
          pNames.filter(
            (pFrom) =>
              pFrom !== pMod.source &&
              (pFrom.startsWith("renderer/") || pFrom.startsWith("shared/")),
          ),
          pGraphBySource,
        );
      }

      if (lBucket === "shared") {
        assertReachableRule(
          pMod,
          "not-in-allowed",
          pNames.filter((pFrom) => pFrom.startsWith("renderer/")),
          pGraphBySource,
        );
      }

      if (lBucket === "main") {
        assertReachableRule(
          pMod,
          "main-must-be-reachable-from-renderer",
          pNames.filter((pFrom) => pFrom.startsWith("renderer/")),
          pGraphBySource,
        );
        assertReachableRule(
          pMod,
          "shared-must-reach-main",
          pNames.filter((pFrom) => pFrom.startsWith("shared/")),
          pGraphBySource,
        );
      }
    }

    // Deterministic LCG PRNG
    let lSeed = 305419896;
    const nextInt = (pMax) => {
      lSeed = (lSeed * 1664525 + 1013904223) % 4294967296;
      return lSeed % pMax;
    };
    const lDepTypesPool = [["local"], ["type-only"], ["local", "import"], []];
    const ORACLE_RUNS = 80;

    const lRuleSet = normalize({
      forbidden: [
        {
          name: "renderer-cannot-reach-main",
          from: { path: "^renderer/" },
          to: { path: "^main/", reachable: true },
        },
        {
          name: "main-must-be-reachable-from-renderer",
          from: { path: "^renderer/" },
          to: { path: "^main/", reachable: false },
        },
        {
          name: "any-to-any-unreachable",
          from: { path: "^(renderer|shared)/" },
          to: { path: "^(renderer|main)/", reachable: false },
        },
        {
          name: "group-no-cross-bucket",
          from: { path: "^(renderer|shared|main)/" },
          to: { pathNot: "^$1/", reachable: true },
        },
        {
          name: "group-must-reach-same-bucket",
          from: { path: "^(renderer|shared|main)/" },
          to: { path: "^$1/", reachable: false },
        },
      ],
      allowed: [
        {
          from: { path: "^renderer/" },
          to: { path: "^shared/", reachable: true },
        },
      ],
      required: [
        {
          name: "shared-must-reach-main",
          module: { path: "^shared/" },
          to: { path: "^main/", reachable: true },
        },
      ],
    });

    for (let lRun = 0; lRun < ORACLE_RUNS; lRun++) {
      const lSize = 3 + nextInt(12);
      const lNames = Array.from({ length: lSize }, (_pVal, pIndex) => {
        const lBucket = pIndex % 3;
        if (lBucket === 0) return `renderer/mod-${pIndex}.ts`;
        if (lBucket === 1) return `shared/mod-${pIndex}.ts`;
        return `main/mod-${pIndex}.ts`;
      });
      const lEdgeLists = new Map(lNames.map((pName) => [pName, []]));
      const lEdgeCount = nextInt(lSize * 3);
      for (let lEdge = 0; lEdge < lEdgeCount; lEdge++) {
        lEdgeLists.get(lNames[nextInt(lSize)]).push({
          resolved: lNames[nextInt(lSize)],
          dependencyTypes: lDepTypesPool[nextInt(lDepTypesPool.length)],
        });
      }
      const lGraph = lNames.map((pSource) => ({
        source: pSource,
        dependencies: lEdgeLists.get(pSource),
      }));
      const lGraphBySource = new Map(lGraph.map((pMod) => [pMod.source, pMod]));

      const lResult = addReachability(lGraph, lRuleSet);
      for (const lMod of lResult) {
        assertModuleParity(lMod, lNames, lGraphBySource);
      }
    }
  });
});
