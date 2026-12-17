#!/usr/bin/env bash
# The exact archive built by the read-only verification job is the only input.
set -euo pipefail
[[ "$PACKAGE" == batch || "$PACKAGE" == subscription || "$PACKAGE" == key || "$PACKAGE" == queue || "$PACKAGE" == single-flight ]] || exit 1
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
tag="$PACKAGE@$VERSION"
file="akariworks-$PACKAGE-$VERSION.tgz"
registry="https://registry.npmjs.org/@akariworks%2f$PACKAGE/$VERSION"
repo=akariworks-dev/core
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
hash() { printf 'sha512-'; openssl dgst -sha512 -binary "$1" | openssl base64 -A; }
tarball="https://registry.npmjs.org/@akariworks/$PACKAGE/-/$PACKAGE-$VERSION.tgz"
metadata() { curl -sS --retry 2 --max-time 30 -o "$temp/meta" -w '%{http_code}' "$registry"; }

# A successful publish can precede both public metadata and archive availability.
# Retry only reads. The 404 decision in the publish job stays separate.
wait_for_npm() {
  local url=$1 output=$2 kind=$3 attempt status
  for attempt in {1..61}; do
    status=$(curl -sSL --retry 3 --max-time 30 -o "$output" -w '%{http_code}' "$url")
    case "$status" in
      200) return 0 ;;
      404) ;;
      *) echo "npm $kind for $tag returned HTTP $status" >&2; return 1 ;;
    esac
    if [[ "$attempt" != 61 ]]; then
      echo "Waiting for npm $kind for $tag (HTTP 404, attempt $attempt)" >&2
      sleep 10
    fi
  done
  echo "npm $kind for $tag unavailable after 61 attempts" >&2
  return 1
}
match_npm() {
  test "$(jq -er .dist.integrity "$temp/meta")" = "$(hash "$file")" || { echo "npm integrity mismatch for $tag"; exit 1; }
}
case "$1" in
  publish)
    case "$(metadata)" in
      200) match_npm; echo "Already published with identical bytes";;
      404) npm publish "./$file" --access public --provenance --ignore-scripts ;;
      *) echo "Cannot confirm npm state"; exit 1 ;;
    esac
    ;;
  release)
    wait_for_npm "$registry" "$temp/meta" metadata
    match_npm
    wait_for_npm "$tarball" "$temp/npm" archive
    cmp "$file" "$temp/npm"
    # Never move an existing tag or overwrite a published asset.
    if gh api "repos/$repo/git/ref/tags/$tag" > "$temp/ref" 2>"$temp/error"; then
      test "$(gh api "repos/$repo/commits/$tag" --jq .sha)" = "$GITHUB_SHA"
    else
      grep -q 'HTTP 404' "$temp/error" || { cat "$temp/error"; exit 1; }
    fi
    if gh release view "$tag" -R "$repo" --json assets,isDraft,isPrerelease > "$temp/release" 2>"$temp/error"; then
      jq -e '(.isDraft or .isPrerelease) | not' "$temp/release"
      if ! jq -e --arg file "$file" '.assets | any(.name==$file)' "$temp/release"; then
        gh release upload "$tag" "$file" -R "$repo"
      fi
    else
      grep -Eqi 'release not found|HTTP 404' "$temp/error" || { cat "$temp/error"; exit 1; }
      gh release create "$tag" "$file" -R "$repo" --target "$GITHUB_SHA" --latest=false --title "$tag" \
        --notes "[Changelog](https://github.com/$repo/blob/$GITHUB_SHA/packages/$PACKAGE/CHANGELOG.md) · [Guide](https://akariworks.dev/core/$PACKAGE/)"
    fi
    test "$(gh api "repos/$repo/commits/$tag" --jq .sha)" = "$GITHUB_SHA"
    gh release download "$tag" -R "$repo" --pattern "$file" --dir "$temp"
    cmp "$file" "$temp/$file"
    echo "Verified $tag $(hash "$file")"
    ;;
  verify)
    wait_for_npm "$registry" "$temp/meta" metadata
    wait_for_npm "$tarball" "$temp/$file" archive
    curl -fsSL --retry 3 "https://github.com/$repo/releases/download/$PACKAGE%40$VERSION/$file" -o "$temp/github.tgz"
    cp "scripts/smoke-$PACKAGE.mjs" "$temp/smoke.mjs"
    cd "$temp"
    match_npm
    cmp "$file" github.tgz
    echo '{"private":true,"type":"module"}' > package.json
    npm install --ignore-scripts --no-audit --no-fund "./$file"
    node smoke.mjs
    ;;
  *) exit 1 ;;
esac
