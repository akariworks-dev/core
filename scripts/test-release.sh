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
  */meta) echo "{\"dist\":{\"integrity\":\"$integrity\"}}" > "$2"; echo "${STATUS:-200}" ;;
  */npm) cp akariworks-queue-0.1.0.tgz "$2" ;;
  *) exit 5 ;;
esac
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
printf '#!/bin/sh\necho npm >> events\n' > npm
chmod +x npm curl gh
STATUS=404 bash "$script" publish
bash "$script" publish
bash "$script" release
bash "$script" release
[[ "$(cat events)" == $'npm\nrelease' ]]
if integrity=wrong bash "$script" publish; then exit 1; fi
if STATUS=403 bash "$script" publish; then exit 1; fi
if GITHUB_SHA=different bash "$script" release; then exit 1; fi
echo corrupt > asset
if bash "$script" release; then exit 1; fi
[[ "$(cat events)" == $'npm\nrelease' ]]
echo 'Offline release and retry checks passed'
