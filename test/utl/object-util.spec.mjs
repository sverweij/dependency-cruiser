/* eslint-disable no-magic-numbers, no-undefined */
import { deepEqual, equal, throws } from "node:assert/strict";
import { has, get, set } from "#utl/object-util.mjs";

describe("[U] object-util", () => {
  describe("[U] has", () => {
    it("should return true if the object has the specified path", () => {
      const lObject = { a: { b: { c: 123 } } };
      equal(has(lObject, "a.b.c"), true);
    });

    it("should return false if the object does not have the specified path", () => {
      const lObject = { a: { b: { c: 123 } } };
      equal(has(lObject, "a.b.d"), false);
    });

    it("should return true if the value at the specified path is falsy", () => {
      equal(has({ a: { b: false } }, "a.b"), true);
      equal(has({ a: { b: 0 } }, "a.b"), true);
      equal(has({ a: { b: "" } }, "a.b"), true);
      equal(has({ a: { b: null } }, "a.b"), true);
    });

    it("should return false for an existing property with an undefined value", () => {
      equal(has({ a: { b: undefined } }, "a.b"), false);
    });

    it("should find inherited properties", () => {
      equal(has(Object.create({ a: 123 }), "a"), true);
    });
  });

  describe("[U] get", () => {
    it("should return the value at the specified path", () => {
      const lObject = { a: { b: { c: 123 } } };
      equal(get(lObject, "a.b.c"), 123);
    });

    it("should return the default value if the path does not exist", () => {
      const lObject = { a: { b: { c: 123 } } };
      equal(get(lObject, "a.b.d", "default"), "default");
    });

    it("should return undefined if the path does not exist and no default value is provided", () => {
      const lObject = { a: { b: { c: 123 } } };
      equal(get(lObject, "a.b.d"), undefined);
    });

    it("should return falsy values instead of the default value", () => {
      equal(get({ a: { b: false } }, "a.b", "default"), false);
      equal(get({ a: { b: 0 } }, "a.b", "default"), 0);
      equal(get({ a: { b: "" } }, "a.b", "default"), "");
    });

    it("should return the default value if an intermediate value is falsy", () => {
      equal(get({ a: false }, "a.b", "default"), "default");
      // inherited properties of boxed falsy primitives don't count either
      equal(get({ a: false }, "a.toString", "default"), "default");
      equal(get({ a: 0 }, "a.toString", "default"), "default");
      equal(get({ a: "" }, "a.length", "default"), "default");
      equal(has({ a: false }, "a.toString"), false);
    });

    it("should return the default for a falsy object or path", () => {
      equal(get(null, "a", "default"), "default");
      equal(get(undefined, "a", "default"), "default");
      equal(get(false, "a", "default"), "default");
      equal(get({ a: 123 }, "", "default"), "default");
      equal(get({ a: 123 }, null, "default"), "default");
    });

    it("should return the default when an intermediate value is null or undefined", () => {
      equal(get({ a: null }, "a.b", "default"), "default");
      equal(get({ a: undefined }, "a.b", "default"), "default");
    });

    it("should return the default for an undefined value but not a null value", () => {
      equal(get({ a: undefined }, "a", "default"), "default");
      equal(get({ a: null }, "a", "default"), null);
    });

    it("should traverse bracket paths, arrays, inherited properties and boxed primitives", () => {
      const lObject = Object.create({ inherited: { value: 123 } });
      lObject.items = [{ name: "first" }];
      lObject.text = "hello";

      equal(get(lObject, "items[0].name"), "first");
      equal(get(lObject, "inherited.value"), 123);
      equal(get(lObject, "text.length"), 5);
      equal(get(lObject, "text[1]"), "e");
    });

    it("should throw when a nonempty path has no keys", () => {
      throws(() => get({}, "[]"), TypeError);
    });
  });

  describe("[U] set", () => {
    it("should set the value at the specified path", () => {
      const lObject = { a: { b: { c: 123 } } };
      set(lObject, "a.b.c", 456);
      equal(lObject.a.b.c, 456);
    });

    it("should create nested objects if the path does not exist", () => {
      const lObject = {};
      set(lObject, "a.b.c", 123);
      equal(lObject.a.b.c, 123);
    });

    it("should replace falsy intermediate values and preserve sibling properties", () => {
      const lObject = { a: { b: false, sibling: 456 } };
      set(lObject, "a.b.c", 123);
      deepEqual(lObject, { a: { b: { c: 123 }, sibling: 456 } });
    });

    it("should use bracket paths with existing arrays", () => {
      const lObject = { items: [{ name: "first" }] };
      set(lObject, "items[0].name", "updated");
      deepEqual(lObject, { items: [{ name: "updated" }] });
    });

    it("should create objects rather than arrays for missing numeric path segments", () => {
      const lObject = {};
      equal(set(lObject, "items[0].name", "first"), undefined);
      deepEqual(lObject, { items: { 0: { name: "first" } } });
    });

    it("should throw when the path has no keys", () => {
      throws(() => set({}, "[]", 123), TypeError);
    });
  });
});
