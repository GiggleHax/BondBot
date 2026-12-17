#!/usr/bin/env bash
# Exercise publication without a registry, credentials, or Docker daemon.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
mkdir -p "$scratch/bin" "$scratch/digests"
cat > "$scratch/bin/docker" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1 $2" == 'buildx imagetools' ]] || exit 1
case "$3" in
  create)
    if [[ "$4" == --dry-run ]]; then
      [[ "${FAIL_DRY_RUN:-0}" != 1 ]] || exit 1
      cat "$MANIFEST"
    else
      [[ "${FAIL_PUSH:-0}" != 1 ]] || exit 1
      printf '%s\n' "$@" >> "$PUSHED"
    fi
    ;;
  inspect)
    [[ "${FAIL_INSPECT:-0}" != 1 ]] || exit 1
    if [[ "${WRONG_RELEASE_DIGEST:-0}" == 1 && "$4" == *:v1.2.3 ]]; then
      printf 'sha256:%064d\n' 8
    else
      printf 'sha256:%064d\n' 9
    fi
    ;;
  *) exit 1 ;;
esac
FAKE
cat > "$scratch/bin/git" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == show ]]; then
  [[ "$2" == "$PREVIOUS_SHA:apps/web/src/lib/bondbot-version.ts" ]] || exit 1
  printf 'export const BONDBOT_VERSION = "%s";\n' "$PREVIOUS_VERSION"
  exit 0
fi
if [[ "$1" == fetch ]]; then
  [[ "$*" == "fetch --no-tags --depth=1 origin $PREVIOUS_SHA" ]]
  exit
fi
[[ "$*" == 'ls-remote --exit-code origin refs/heads/main' ]] || exit 1
[[ "${FAIL_MAIN:-0}" != 1 ]] || exit 1
printf '%s\trefs/heads/main\n' "$MAIN_SHA"
FAKE
chmod +x "$scratch/bin/"*
export PATH="$scratch/bin:$PATH"
export IMAGE=registry.example.test/project/app
export DIGESTS_DIRECTORY="$scratch/digests"
export GITHUB_REF=refs/heads/main
export GITHUB_EVENT_NAME=workflow_dispatch GITHUB_RUN_ATTEMPT=1
export GITHUB_SHA=1111111111111111111111111111111111111111
export MAIN_SHA="$GITHUB_SHA"
export GITHUB_OUTPUT="$scratch/outputs"
export MANIFEST="$scratch/manifest.json"
export PUSHED="$scratch/pushed"
export TAGS="$IMAGE:sha-$GITHUB_SHA"$'\n'"$IMAGE:edge"
cat > "$MANIFEST" <<'JSON'
{"manifests":[{"platform":{"os":"linux","architecture":"amd64"}},{"platform":{"os":"linux","architecture":"arm64"}}]}
JSON
one="$(printf '%064d' 1)"
two="$(printf '%064d' 2)"
: > "$DIGESTS_DIRECTORY/$one"
publish() {
  rm -f "$PUSHED" "$GITHUB_OUTPUT"
  (cd "$scratch" && bash "$root/.github/actions/publish-image/publish.sh") > "$scratch/log" 2>&1
}
publish || fail 'Depot multi-platform publication failed'
grep -Fxq "$IMAGE:edge" "$PUSHED" || fail 'current main did not publish edge'
grep -Fxq "$IMAGE@sha256:$one" "$PUSHED" || fail 'source digest was not used'
grep -Eq '^digest=sha256:[a-f0-9]{64}$' "$GITHUB_OUTPUT" || fail 'attestation digest was not returned'

: > "$DIGESTS_DIRECTORY/$two"
publish || fail 'native architecture publication failed'
grep -Fxq "$IMAGE@sha256:$two" "$PUSHED" || fail 'second architecture was omitted'

MAIN_SHA=2222222222222222222222222222222222222222 publish || fail 'superseded main lost its commit publication'
grep -Fxq "$IMAGE:sha-$GITHUB_SHA" "$PUSHED" || fail 'superseded main lost its commit tag'
if grep -Fxq "$IMAGE:edge" "$PUSHED"; then fail 'superseded main moved edge'; fi

export PREVIOUS_SHA=3333333333333333333333333333333333333333
export PREVIOUS_VERSION=1.2.2
mkdir -p "$scratch/apps/web/src/lib"
printf 'export const BONDBOT_VERSION = "1.2.3";\n' > "$scratch/apps/web/src/lib/bondbot-version.ts"
BONDBOT_BEFORE="$PREVIOUS_SHA" publish || fail 'version bump failed to publish'
grep -Fxq "$IMAGE:v1.2.3" "$PUSHED" || fail 'main version bump did not publish its version tag'
WRONG_RELEASE_DIGEST=1 BONDBOT_BEFORE="$PREVIOUS_SHA" publish && fail 'different release digest passed verification'
[[ ! -s "$GITHUB_OUTPUT" ]] || fail 'mismatched release tag returned a successful attestation digest'
MAIN_SHA=2222222222222222222222222222222222222222 BONDBOT_BEFORE="$PREVIOUS_SHA" publish || fail 'superseded bump lost its release publication'
grep -Fxq "$IMAGE:v1.2.3" "$PUSHED" || fail 'superseded bump lost its version tag'
if grep -Fxq "$IMAGE:edge" "$PUSHED"; then fail 'superseded bump moved edge'; fi
PREVIOUS_VERSION=1.2.3 BONDBOT_BEFORE="$PREVIOUS_SHA" publish || fail 'unchanged version failed to publish'
if grep -Fxq "$IMAGE:v1.2.3" "$PUSHED"; then fail 'unchanged version moved the release tag'; fi
BONDBOT_BEFORE=invalid publish && fail 'invalid prior revision passed validation'
[[ ! -e "$PUSHED" ]] || fail 'invalid prior revision published tags'

GITHUB_EVENT_NAME=schedule FAIL_MAIN=1 publish || fail 'nightly snapshot depended on main staying still'
grep -Fxq "$IMAGE:edge" "$PUSHED" || fail 'nightly snapshot omitted edge'
GITHUB_EVENT_NAME=schedule GITHUB_RUN_ATTEMPT=2 MAIN_SHA=2222222222222222222222222222222222222222 publish || fail 'nightly rerun lost its commit tag'
if grep -Fxq "$IMAGE:edge" "$PUSHED"; then fail 'stale nightly rerun moved edge'; fi

export GITHUB_REF=refs/tags/v1.2.3
export TAGS="$IMAGE:v1.2.3"$'\n'"$IMAGE:v1.2"$'\n'"$IMAGE:latest"
FAIL_MAIN=1 publish || fail 'release publication unnecessarily depends on main'
for tag in v1.2.3 v1.2 latest; do
  grep -Fxq "$IMAGE:$tag" "$PUSHED" || fail "release tag $tag was lost"
done

for failure in FAIL_DRY_RUN FAIL_PUSH FAIL_INSPECT; do
  export "$failure=1"
  publish && fail "$failure was ignored"
  [[ ! -s "$GITHUB_OUTPUT" ]] || fail "$failure returned a successful attestation digest"
  unset "$failure"
done

# Invalid inputs must fail before any public tag is written.
export GITHUB_REF=refs/heads/main
FAIL_MAIN=1 publish && fail 'main lookup failure was ignored'
[[ ! -e "$PUSHED" ]] || fail 'published after a failed main lookup'
printf '{"manifests":[{"platform":{"os":"linux","architecture":"amd64"}}]}' > "$MANIFEST"
publish && fail 'missing arm64 passed validation'
[[ ! -e "$PUSHED" ]] || fail 'incomplete manifest was tagged'
rm "$DIGESTS_DIRECTORY/"*
publish && fail 'empty digest directory passed validation'
touch "$DIGESTS_DIRECTORY/invalid"
publish && fail 'malformed digest passed validation'
echo 'Image publication smoke passed.'
