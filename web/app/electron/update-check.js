// Looks whether a newer version is out, and only says so: nothing is downloaded or installed, and the download page is the project's own website. It asks
// GitHub's public list of this project's releases (every build is published there), sending nothing but the request itself. The addresses in the answer are never
// used, so a tampered answer could at worst show a wrong version number.

const RELEASES = "https://api.github.com/repos/MediaVerseStudio/MediaVerse-Studio/releases?per_page=30";
const TIMEOUT_MS = 15_000;
/** The file a release must hold to be a release for this system (Windows, Linux and Android builds do not always come out together). */
const BUILDS = { win32: /\.exe$/i, linux: /(\.(deb|AppImage)|linux.*\.tar\.gz)$/i };
const PAGES = { win32: "https://mediaverse.studio/download.html", linux: "https://mediaverse.studio/linux.html" };

/** "v0.9.5" or "v0.9.5-linux-beta1" as [0, 9, 5]; null when it is not a version. */
function versionOf(text) {
  const match = /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?![\d.])/.exec(String(text ?? ""));
  return match ? match.slice(1).map(Number) : null;
}

function compare(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * The newest version with a build for `platform`, as "0.9.6", or null. GitHub's "pre-release" mark is not looked at: every version so far carries it, as the
 * program is a public beta.
 */
function newestFor(releases, platform) {
  const build = BUILDS[platform];
  if (!build || !Array.isArray(releases)) return null;
  let newest = null;
  for (const release of releases) {
    if (!release || release.draft === true) continue;
    const version = versionOf(release.tag_name);
    if (!version || !Array.isArray(release.assets) || !release.assets.some((a) => a?.state !== "starter" && build.test(String(a?.name ?? "")))) continue;
    if (!newest || compare(version, newest) > 0) newest = version;
  }
  return newest && newest.join(".");
}

/** `{ state: "newer" | "current" | "unknown", version, page }`; `version` is the newest one found. It never throws: no answer is "unknown". */
async function checkForUpdate({ fetch, current, platform }) {
  const page = PAGES[platform] ?? PAGES.win32;
  const unknown = { state: "unknown", version: null, page };
  const mine = versionOf(current);
  if (!mine) return unknown;
  try {
    const reply = await fetch(RELEASES, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": `MediaVerse-Studio/${mine.join(".")}` },
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!reply.ok) return unknown;
    const version = newestFor(await reply.json(), platform);
    if (!version) return unknown;
    return { state: compare(versionOf(version), mine) > 0 ? "newer" : "current", version, page };
  } catch {
    return unknown;
  }
}

module.exports = { checkForUpdate, newestFor, versionOf, PAGES };
