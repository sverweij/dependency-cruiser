import { deepEqual } from "node:assert/strict";
import extractWithSwc from "./extract-with-swc.utl.mjs";

describe("[U] extract/swc - type imports", () => {
  // // normal fail, but Visitor.visitTsTypeAnnotation doesn't seem to get called
  // it("extracts type imports in const declarations", () => {
  //   deepEqual(
  //     extractWithSwc("const tiepetjes: import('./types').T;"),
  //   [
  //     {
  //       module: "./types",
  //       moduleSystem: "es6",
  //       dynamic: false,
  //       exoticallyRequired: false,
  //     },
  //   ]);
  // });

  // swc barfs with: Error: internal error: entered unreachable code: parse_lit should not be called
  // it("extracts type imports in const declarations (template literal argument)", () => {
  //   deepEqual(
  //     extractWithSwc("const tiepetjes: import(`./types`).T;"),
  //   [
  //     {
  //       module: "./types",
  //       moduleSystem: "es6",
  //       dynamic: false,
  //       exoticallyRequired: false,
  //     },
  //   ]);
  // });

  // normal fail, but pNode in Visitor.visitTsTypeAnnotation(pNode) equals null
  // it("extracts type imports in parameter declarations", () => {
  //   deepEqual(
  //     extractWithSwc(
  //       "function f(snort: import('./vypes').T){console.log(snort.bla)}"
  //     ),
  //   [
  //     {
  //       module: "./vypes",
  //       moduleSystem: "es6",
  //       dynamic: false,
  //       exoticallyRequired: false,
  //     },
  //   ]);
  // });

  it("extracts type imports in class members", () => {
    deepEqual(
      extractWithSwc(
        "class Klass{ private membert: import('./wypes').T; constructor() { membert = 'x'}}",
      ),
      [
        {
          module: "./wypes",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: ["type-import"],
        },
      ],
    );
  });

  // swc fails with: "Error: internal error: entered unreachable code: parse_lit should not be called"
  // it("leaves type imports with template literals with placeholders alone", () => {
  //   deepEqual(
  //     // typescript/lib/protocol.d.ts has this thing
  //     // eslint-disable-next-line no-template-curly-in-string
  //     extractWithSwc("const tiepetjes: import(`./types/${lalala()}`).T;")
  //   []);
  // });

  it("leaves 'import equals' of variables alone", () => {
    deepEqual(
      // typescript/lib/protocol.d.ts has this thing
      extractWithSwc("import protocol = ts.server.protocol"),
      [],
    );
  });

  it("extracts type imports (typescript 3.8+)", () => {
    deepEqual(extractWithSwc("import type { SomeType } from './some-module'"), [
      {
        module: "./some-module",
        moduleSystem: "es6",
        dynamic: false,
        exoticallyRequired: false,
        dependencyTypes: ["import", "type-only"],
      },
    ]);
  });

  it("extracts imports whose specifiers are all type-only (typescript 4.5+)", () => {
    deepEqual(
      extractWithSwc(
        "import { type SomeType, type SomeOtherType } from './some-module'",
      ),
      [
        {
          module: "./some-module",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: ["import", "type-only"],
        },
      ],
    );
  });

  it("retains a default value import alongside inline type imports", () => {
    deepEqual(
      extractWithSwc("import klaatu, { type slork } from './ts-typical';"),
      [
        {
          module: "./ts-typical",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: ["import"],
        },
      ],
    );
  });

  it("extracts imports with mixed type-only and value specifiers as runtime imports (typescript 4.5+)", () => {
    deepEqual(
      extractWithSwc(
        "import { type SomeType, SomeOtherThing } from './some-module'",
      ),
      [
        {
          module: "./some-module",
          moduleSystem: "es6",
          dynamic: false,
          exoticallyRequired: false,
          dependencyTypes: ["import"],
        },
      ],
    );
  });
});
