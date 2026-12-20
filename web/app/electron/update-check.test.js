const assert = require("node:assert/strict");
const { test } = require("node:test");
const { checkForUpdate, newestFor, versionOf, PAGES } = require("./update-check");
const { isAllowedExternal } = require("./external-links");

const release = (tag, names, extra = {}) => ({ tag_name: tag, draft: false, prerelease: true, assets: names.map((name) => ({ name, state: "uploaded" })), ...extra });
const windows = (v) => release(`v${v}`, [`MediaVerse-Studio-${v}.apk`, "MediaVerse-Studio-Setup.exe", "MediaVerse-Studio-Source-abc.zip"]);
const linux = (v, beta = 1) => release(`v${v}-linux-beta${beta}`, [`MediaVerse-Studio-${v}-linux-beta${beta}-amd64.deb`, `MediaVerse-Studio-${v}-linux-beta${beta}-third-party-sources.tar`]);
const answer = (body, ok = true) => async () => ({ ok, json: async () => body });

test("versions are read from release names", () => {
  assert.deepEqual(versionOf("v0.9.5"), [0, 9, 5]);
  assert.deepEqual(versionOf("v0.10.0-linux-beta2"), [0, 10, 0]);
  for (const odd of ["", null, "latest", "v1.2", "1.2.3.4", "x0.9.5"]) assert.equal(versionOf(odd), null, String(odd));
});

test("the newest release with a build for this system is found, by number and not by order", () => {
  const debOnly = release("v0.9.6", ["mediaverse-studio_0.9.6_amd64.deb"]);
  const list = [linux("0.9.5"), windows("0.9.9"), windows("0.10.0"), windows("0.9.5"), debOnly];
  assert.equal(newestFor(list, "win32"), "0.10.0");
  assert.equal(newestFor(list, "linux"), "0.9.6");
  assert.equal(newestFor(list, "darwin"), null);
});

test("drafts, files still being uploaded and odd answers are passed over", () => {
  const uploading = release("v3.0.0", [], { assets: [{ name: "MediaVerse-Studio-Setup.exe", state: "starter" }] });
  assert.equal(newestFor([{ ...windows("2.0.0"), draft: true }, uploading, windows("0.9.5"), null, {}], "win32"), "0.9.5");
  for (const odd of [null, {}, "x", []]) assert.equal(newestFor(odd, "win32"), null);
});

test("newer, current and a copy newer than any release", async () => {
  const check = (current) => checkForUpdate({ fetch: answer([windows("0.9.6")]), current, platform: "win32" });
  assert.deepEqual(await check("0.9.5"), { state: "newer", version: "0.9.6", page: PAGES.win32 });
  assert.equal((await check("0.9.6")).state, "current");
  assert.equal((await check("0.10.0")).state, "current");
});

test("no answer, a refusal or nonsense is unknown, never an error", async () => {
  const offline = async () => { throw new Error("offline"); };
  for (const fetch of [offline, answer({}, false), answer({ message: "rate limit" }), async () => ({ ok: true, json: async () => JSON.parse("<html>") })]) {
    assert.equal((await checkForUpdate({ fetch, current: "0.9.5", platform: "win32" })).state, "unknown");
  }
});

test("the request names only the program and its version, and the pages offered may be opened", async () => {
  let asked;
  await checkForUpdate({ fetch: async (url, options) => { asked = { url, ...options }; return { ok: false }; }, current: "0.9.5", platform: "linux" });
  assert.equal(new URL(asked.url).host, "api.github.com");
  assert.deepEqual(Object.keys(asked.headers).sort(), ["Accept", "User-Agent"]);
  assert.equal(asked.headers["User-Agent"], "MediaVerse-Studio/0.9.5");
  for (const page of Object.values(PAGES)) assert.equal(isAllowedExternal(page), true, page);
});
