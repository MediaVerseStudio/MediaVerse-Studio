#!/usr/bin/env bash
# Says whether the Linux build should run for the changes between two commits: "yes: <why>" or "no: <why>".
# It runs when Linux code changed or when the version number did (owner, 2026-12-19). Used by .github/workflows/linux.yml.
#
#   bash tools/linux/needs-build.sh <before> <after>
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
before="$1"
after="$2"

# A new branch or a rewritten one has no earlier commit to compare with.
if ! git cat-file -e "$before^{commit}" 2>/dev/null; then echo "yes: no earlier commit to compare with"; exit 0; fi

version() { git show "$1:web/app/package.json" | sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' | head -n 1; }
old="$(version "$before")"
new="$(version "$after")"
if [ "$old" != "$new" ]; then echo "yes: version $old is now $new"; exit 0; fi

# Files that are for Linux, carry Linux-specific code blocks, or define the pinned native sources.
files="$(git diff --name-only "$before" "$after" -- tools/linux .github/workflows/linux.yml third_party/provenance.toml apps/cd-helper \
  apps/sidecar/src/native_alsa.rs apps/sidecar/src/native_audio.rs apps/sidecar/src/os_priority.rs \
  apps/sidecar/src/symphonia_decode.rs apps/sidecar/src/vision_reader.rs \
  web/app/electron/firewall.js web/app/electron/sidecar.js ':(glob)web/app/electron/*linux*')"
# Shared code files where a changed line is about Linux.
lines="$(git diff --name-only -G'[Ll]inux|not\(windows\)|cfg\(unix\)|target_os|win32' "$before" "$after" -- \
  ':(glob)**/*.rs' ':(glob)**/Cargo.toml' ':(glob)web/app/src/**' ':(glob)web/app/electron/**' tools/licences)"
changed="$(printf '%s\n%s\n' "$files" "$lines" | sed '/^$/d' | sort -u | paste -sd ' ' -)"
if [ -n "$changed" ]; then echo "yes: Linux code changed in $changed"; else echo "no: neither Linux code nor the version changed"; fi
