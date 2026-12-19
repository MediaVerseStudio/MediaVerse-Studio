#!/usr/bin/env bash
# Builds the C programs and libraries the Linux version needs, from the same pinned sources as the Windows version:
#   LAME 4.1                        third_party/build/linux/lame/bin/lame        (a separate program, unmodified)
#   libcdio and libcdio-paranoia    third_party/build/linux/prefix               (static, linked into the CD helper)
#
#   bash tools/linux/build-native.sh
#
# The archives are fetched into third_party/source if they are not there yet, and are used only if their SHA-256 is the one in
# third_party/provenance.toml. Needs what setup-dev.sh installs. Does nothing when the result is already up to date.
# The Windows twins are tools/build-lame-4.1.ps1 and tools/build-libcdio-mingw.sh.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source="$root/third_party/source"
build="$root/third_party/build/linux"
cdio_revision=50b9fad33cb64d788413c50a02872b02e0c0bf02
paranoia_revision=89b42f2b0225ce20ac325a3c14b298bb5af6f79c

# file name, address
archives=(
  "lame-4.1.tar.gz https://downloads.sourceforge.net/project/lame/lame/4.1/lame-4.1.tar.gz"
  "libcdio-$cdio_revision.tar.gz https://github.com/libcdio/libcdio/archive/$cdio_revision.tar.gz"
  "libcdio-paranoia-$paranoia_revision.tar.gz https://github.com/libcdio/libcdio-paranoia/archive/$paranoia_revision.tar.gz"
)

# What the result was made from: this script and the pinned archives.
stamp="$( { cat "${BASH_SOURCE[0]}"; grep -E '^sha256' "$root/third_party/provenance.toml"; } | sha256sum | cut -d' ' -f1)"
if [ -f "$build/stamp" ] && [ "$(cat "$build/stamp")" = "$stamp" ] \
  && [ -x "$build/lame/bin/lame" ] && [ -f "$build/prefix/lib/libcdio_paranoia.a" ] \
  && [ -f "$source/lame-4.1.tar.gz" ] && [ -f "$source/libcdio-$cdio_revision.tar.gz" ] && [ -f "$source/libcdio-paranoia-$paranoia_revision.tar.gz" ]; then
  echo "LAME and libcdio are up to date."
  exit 0
fi

mkdir -p "$source"
for entry in "${archives[@]}"; do
  read -r file address <<<"$entry"
  wanted="$(awk -v name="source_archive = \"$file\"" '{ sub(/\r$/, "") } $0 == name { found = 1 } found && /^sha256/ { gsub(/"/, "", $3); print tolower($3); exit }' "$root/third_party/provenance.toml")"
  [ -n "$wanted" ] || { echo "No SHA-256 for $file in third_party/provenance.toml." >&2; exit 1; }
  if [ ! -f "$source/$file" ]; then
    echo "Fetching $file..."
    curl --proto '=https' --proto-redir '=https' -sSfL --retry 3 "$address" -o "$source/$file.part"
    mv "$source/$file.part" "$source/$file"
  fi
  echo "$wanted  $source/$file" | sha256sum -c --quiet - || { echo "$file is not the pinned archive; it was not used." >&2; exit 1; }
done

rm -rf "$build"
mkdir -p "$build/src/lame" "$build/src/libcdio" "$build/src/libcdio-paranoia"
tar xzf "$source/lame-4.1.tar.gz" -C "$build/src/lame" --strip-components=1
tar xzf "$source/libcdio-$cdio_revision.tar.gz" -C "$build/src/libcdio" --strip-components=1
tar xzf "$source/libcdio-paranoia-$paranoia_revision.tar.gz" -C "$build/src/libcdio-paranoia" --strip-components=1

# Runs a build step quietly; its messages are shown only when it fails.
quietly() {
  local log="$build/$1.log"
  shift
  "$@" >"$log" 2>&1 || { tail -n 40 "$log" >&2; echo "Failed; the full log is $log" >&2; exit 1; }
}

build_lame() {
  cd "$build/src/lame"
  ./configure --prefix="$build/lame" --disable-shared --enable-static --disable-gtktest --disable-decoder
  make -j"$(nproc)"
  make install
  strip "$build/lame/bin/lame"
}

# Only `include` and `lib` are built, as in tools/build-libcdio-mingw.sh.
build_cdio() {
  cd "$build/src/$1"
  shift
  autoreconf -fi
  ./configure --prefix="$build/prefix" --with-pic --disable-shared --enable-static --disable-cxx --disable-example-progs "$@"
  for part in include lib; do
    make -C "$part" -j"$(nproc)"
    make -C "$part" install
  done
  make install-pkgconfigDATA
}

echo "Building LAME 4.1..."
quietly lame bash -c "set -euo pipefail; build='$build'; $(declare -f build_lame); build_lame"
echo "Building libcdio..."
quietly libcdio bash -c "set -euo pipefail; build='$build'; $(declare -f build_cdio); build_cdio libcdio --disable-vcd-info --without-cd-drive --without-cd-info --without-cdda-player --without-cd-read --without-iso-info --without-iso-read --disable-cddb --disable-joliet"
echo "Building libcdio-paranoia..."
quietly libcdio-paranoia env PKG_CONFIG_PATH="$build/prefix/lib/pkgconfig" bash -c "set -euo pipefail; build='$build'; $(declare -f build_cdio); build_cdio libcdio-paranoia --without-cd-paranoia --without-cd-info"

"$build/lame/bin/lame" --version | head -n 1
echo "$stamp" > "$build/stamp"
