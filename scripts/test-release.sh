#!/usr/bin/env bash
# Exercise retries and refusals offline. Stub every external service.
set -euo pipefail
script="$PWD/scripts/release.sh"
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
cd "$root"
export PACKAGE=queue VERSION=0.1.0 GITHUB_SHA=abc PATH="$PWD:$PATH"
file=akariworks-queue-0.1.0.tgz
echo test > "$file"
export integrity="sha512-$(openssl dgst -sha512 -binary "$file" | openssl base64 -A)"
cat > curl <<'MOCK'
#!/usr/bin/env bash
set -eu
while [[ "$1" != -o ]]; do shift; done
case "$2" in
  */meta)
    kind=metadata
    printf '{"dist":{"integrity":"%s"}}' "$integrity" > "$2"
    ;;
  */npm|*/akariworks-queue-0.1.0.tgz)
    kind=archive
    cp akariworks-queue-0.1.0.tgz "$2"
    if [[ "${CORRUPT:-}" == yes ]]; then echo corrupt > "$2"; fi
    ;;
  */github.tgz) cp asset "$2"; exit 0 ;;
  *) exit 5 ;;
esac
echo "$kind" >> reads
if [[ "${DELAY:-}" == "$kind" && $(grep -c "^$kind$" reads) -le "${MISSES:-1}" ]]; then
  echo 404
elif [[ "${FAIL:-}" == "$kind" ]]; then
  echo 403
else
  echo "${STATUS:-200}"
fi
MOCK
cat > gh <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$*" in
  'api '*'/git/ref/'*) if [[ ! -e tag ]]; then echo 'HTTP 404' >&2; exit 1; fi ;;
  'api '*'/commits/'*) cat tag ;;
  'release view'*) if [[ ! -e asset ]]; then echo 'release not found' >&2; exit 1; fi
    echo '{"assets":[{"name":"akariworks-queue-0.1.0.tgz"}],"isDraft":false,"isPrerelease":false}' ;;
  'release create'*) echo "$GITHUB_SHA" > tag; cp "$4" asset; echo release >> events ;;
  'release download'*) cp asset "${!#}/akariworks-queue-0.1.0.tgz" ;;
  *) exit 5 ;;
esac
MOCK
mkdir scripts
touch scripts/smoke-queue.mjs
printf '#!/bin/sh\ncase "$1" in publish) echo npm >> events ;; install) exit 0 ;; *) exit 1 ;; esac\n' > npm
printf '#!/bin/sh\ntest "$1" = smoke.mjs\n' > node
printf '#!/bin/sh\ntest "$1" = 10 && echo sleep >> reads\n' > sleep
chmod +x npm curl gh node sleep
STATUS=404 bash "$script" publish
bash "$script" publish
# A delayed archive must not create a tag before its bytes match.
for kind in metadata archive; do
  : > reads
  if DELAY=$kind MISSES=61 bash "$script" release 2> failure; then exit 1; fi
  grep -q "$kind .*unavailable after 61 attempts" failure
  [[ $(grep -c "^$kind$" reads) == 61 && $(grep -c '^sleep$' reads) == 60 ]]
  : > reads
  if FAIL=$kind bash "$script" release 2> failure; then exit 1; fi
  grep -q "HTTP 403" failure
  [[ $(grep -c "^$kind$" reads) == 1 && $(grep -c '^sleep$' reads) == 0 ]]
done
if CORRUPT=yes bash "$script" release; then exit 1; fi
[[ ! -e tag && ! -e asset && "$(cat events)" == npm ]]
: > reads
DELAY=metadata MISSES=26 bash "$script" release
[[ $(grep -c '^metadata$' reads) == 27 ]]
: > reads
DELAY=archive MISSES=6 bash "$script" release
[[ $(grep -c '^archive$' reads) == 7 ]]
: > reads
DELAY=archive MISSES=2 bash "$script" verify
[[ $(grep -c '^archive$' reads) == 3 ]]
if CORRUPT=yes bash "$script" verify; then exit 1; fi
[[ "$(cat events)" == $'npm\nrelease' ]]
if integrity=wrong bash "$script" publish; then exit 1; fi
if STATUS=403 bash "$script" publish; then exit 1; fi
if GITHUB_SHA=different bash "$script" release; then exit 1; fi
echo corrupt > asset
if bash "$script" release; then exit 1; fi
[[ "$(cat events)" == $'npm\nrelease' ]]
echo 'Offline release and retry checks passed'
