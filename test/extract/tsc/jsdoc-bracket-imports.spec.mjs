import { deepEqual } from "node:assert/strict";
import extractTypescript from "./extract-typescript.utl.mjs";

describe("[U] ast-extractors/extract-typescript - jsdoc 'bracket' imports", () => {
  it("extracts @type whole module", () => {
    deepEqual(
      extractTypescript(
        "/** @type {import('./hello.mjs')} */ export default {};",
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts @type one type from a module", () => {
    deepEqual(
      extractTypescript("/** @type {import('./hello.mjs').thing} */", [], true),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts @typedef whole module", () => {
    deepEqual(
      extractTypescript(
        "/** @typedef {import('./hello.mjs')} Hello */ ",
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });
  //         * @returns {import('./goodby.mjs).wave} A goodbye
  it("extracts @param & @returns for a function definitions", () => {
    deepEqual(
      extractTypescript(
        `/**
        * This function says hello and goodbye
        * 
        * @param {import('./hello.mjs')} pHello a hello
        * @returns {import('./goodbye.mjs').waveyWavey} A goodbye
        */
       function findGoodbyeForGreeting(pHello) {
        return Goodbyes[pHello];
      }`,
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
        {
          module: "./goodbye.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts @type whole module even when wrapped in type shenanigans (Partial)", () => {
    deepEqual(
      extractTypescript(
        "/** @type {Partial<import('./hello.mjs')>} */",
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts @type whole module even when wrapped in type shenanigans (union)", () => {
    deepEqual(
      extractTypescript(
        "/** @type {import('./hello.mjs')|import('./goodbye.mjs')} */",
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
        {
          module: "./goodbye.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts @type whole module even when wrapped in type shenanigans (Map)", () => {
    deepEqual(
      extractTypescript(
        "/** @type {Map<string,import('./hello.mjs')>} */",
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts @type whole module even when wrapped in type shenanigans (Map & Partial)", () => {
    deepEqual(
      extractTypescript(
        "/** @type {Map<string, Partial<import('./hello.mjs')>>} */",
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });
  it("extracts @returns wrapped in type shenanigans)", () => {
    deepEqual(
      extractTypescript(
        "/** @returns {Promise<import('./types.js').IPartialInitConfig>} */",
        [],
        true,
      ),
      [
        {
          module: "./types.js",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts from the @property tags of a @typedef", () => {
    deepEqual(
      extractTypescript(
        `/**
        * @typedef {object} Greeting
        * @property {import('./hello.mjs').hello} hello a hello
        * @property {Array<import('./goodbye.mjs').wave>} [waves] some waves
        */`,
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
        {
          module: "./goodbye.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts from the @param & @returns tags of a @callback", () => {
    deepEqual(
      extractTypescript(
        `/**
        * @callback GreetingFinder
        * @param {import('./hello.mjs').hello} pHello a hello
        * @returns {import('./goodbye.mjs').wave} a goodbye
        */`,
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
        {
          module: "./goodbye.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts from the constraint of a @template", () => {
    deepEqual(
      extractTypescript(
        `/**
        * @template {import('./hello.mjs').hello} T
        * @param {T} pHello a hello
        */
        function greet(pHello) {}`,
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("extracts from the type arguments of an @extends", () => {
    deepEqual(
      extractTypescript(
        `/** @extends {Set<import('./hello.mjs').hello>} */
        class Greetings extends Set {}`,
        [],
        true,
      ),
      [
        {
          module: "./hello.mjs",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: [
            "type-only",
            "import",
            "jsdoc",
            "jsdoc-bracket-import",
          ],
        },
      ],
    );
  });

  it("leaves @type things alone that are not imports (but that look a bit like them)", () => {
    deepEqual(
      extractTypescript(
        "/** @type {notAnImport('./hello.mjs').thing} */",
        [],
        true,
      ),
      [],
    );
  });
  it("leaves @type things alone that is empty", () => {
    deepEqual(extractTypescript("/** @type } */", [], true), []);
  });
});
