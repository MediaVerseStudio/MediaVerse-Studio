import assert from "node:assert/strict";
import { test } from "node:test";
import { systemName } from "./system-name.ts";

test("the system is read from the browser's own description", () => {
  assert.equal(systemName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150.0.0.0"), "Windows");
  assert.equal(systemName("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/150.0.0.0"), "Linux");
  assert.equal(systemName(""), "Windows");
});
