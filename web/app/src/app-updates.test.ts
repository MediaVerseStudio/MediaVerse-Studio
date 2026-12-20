import assert from "node:assert/strict";
import { test } from "node:test";
import { channelOf, checkRelease, newestFor } from "./app-updates.ts";

const release = (tag: string, ...names: string[]) => ({ tag_name: tag, draft: false, assets: names.map((name) => ({ name, state: "uploaded" })) });
const list = [
  release("v0.9.7", "MediaVerse-Studio-Setup.exe", "MediaVerse-Studio-0.9.7.apk"),
  release("v0.9.6", "MediaVerse-Studio-0.9.6.apk", "live-on-google-play.txt"),
  release("v0.10.0-linux-beta1", "mediaverse-studio_0.10.0_amd64.deb"),
  release("v0.9.5", "MediaVerse-Studio-0.9.5.apk", "live-on-google-play.txt", "live-on-samsung-tv.txt"),
];
const answering = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

test("each copy hears only of versions it can be updated to", () => {
  assert.equal(newestFor(list, "apk"), "0.9.7");
  assert.equal(newestFor(list, "google-play"), "0.9.6");
  assert.equal(newestFor(list, "samsung-tv"), "0.9.5");
  assert.equal(newestFor([release("v0.9.9")], "apk"), null);
  assert.equal(newestFor([{ ...list[0], draft: true }, null, {}, { tag_name: "v1.0.0", assets: "x" }], "apk"), null);
});

test("only Google Play counts as Google Play", () => {
  assert.equal(channelOf("com.android.vending"), "google-play");
  for (const other of ["com.google.android.packageinstaller", "", null, undefined]) assert.equal(channelOf(other), "apk");
});

test("the answer is newer, current or unknown, and it never throws", async () => {
  assert.deepEqual(await checkRelease("0.9.5", "google-play", answering(list)), { state: "newer", version: "0.9.6", page: "https://play.google.com/store/apps/details?id=studio.mediaverse.app" });
  assert.equal((await checkRelease("0.9.5", "samsung-tv", answering(list))).state, "current");
  assert.equal((await checkRelease("0.9.5", "samsung-tv", answering([release("v0.9.9", "a.apk")]))).state, "current", "not in the store yet");
  assert.equal((await checkRelease("0.9.8", "apk", answering(list))).state, "current");
  assert.equal((await checkRelease("0.9.5", "apk", answering({ message: "rate limit" }, false))).state, "unknown");
  assert.equal((await checkRelease("0.9.5", "apk", answering({ message: "odd" }))).state, "unknown");
  assert.equal((await checkRelease("browser", "apk", answering(list))).state, "unknown");
  assert.equal((await checkRelease("0.9.5", "apk", (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch)).state, "unknown");
});
