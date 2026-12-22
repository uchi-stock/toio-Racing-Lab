import { expect, test } from "vitest";
import { extractScriptSrcs, hasNewVersion, normalizeScriptSrc } from "./updateVersionCheck.js";

test("スクリプト名が変われば新バージョンとみなす（#1709）", () => {
  expect(extractScriptSrcs('<script src="/assets/index-abc.js"></script>')).toEqual(["/assets/index-abc.js"]);
  expect(hasNewVersion(["/assets/index-abc.js"], '<script src="/assets/index-def.js"></script>')).toBe(true);
  expect(hasNewVersion(["/assets/index-abc.js"], '<script src="/assets/index-abc.js"></script>')).toBe(false);
  expect(hasNewVersion(["/assets/index-abc.js"], "<html></html>")).toBe(false);
});

test("相対パスと絶対パスの表記違いでは誤検知しない", () => {
  expect(normalizeScriptSrc("assets/index-abc.js")).toBe("/assets/index-abc.js");
  expect(hasNewVersion(["assets/index-abc.js"], '<script src="/assets/index-abc.js"></script>')).toBe(false);
  expect(hasNewVersion(["assets/index-abc.js"], '<script src="/assets/index-def.js"></script>')).toBe(true);
});

test("単一引用符のsrcも取り出す", () => {
  expect(extractScriptSrcs("<script type='module' src='/assets/index-abc.js'></script>")).toEqual([
    "/assets/index-abc.js",
  ]);
});
