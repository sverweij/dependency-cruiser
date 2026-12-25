/* eslint-disable no-magic-numbers, no-undefined */
import { equal } from "node:assert/strict";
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
  });
});
