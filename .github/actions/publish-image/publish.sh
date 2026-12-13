#!/usr/bin/env bash
# Called only after the app image's credential scan passes, under a per-image publication lock.
set -euo pipefail
shopt -s nullglob
files=("${DIGESTS_DIRECTORY:?}"/*)
if [[ ${#files[@]} -lt 1 || ${#files[@]} -gt 2 ]]; then
  echo "Expected one or two image digests, found ${#files[@]}." >&2
  exit 1
fi
sources=()
for file in "${files[@]}"; do
  digest="${file##*/}"
  [[ "$digest" =~ ^[a-f0-9]{64}$ && -f "$file" ]] || { echo "Invalid image digest." >&2; exit 1; }
  sources+=("${IMAGE:?}@sha256:${digest}")
done

# Verify both platforms before making any tag discoverable.
manifest="$(docker buildx imagetools create --dry-run "${sources[@]}")"
for arch in amd64 arm64; do
  jq -e --arg arch "$arch" \
    'any(.manifests[]; .platform.os == "linux" and .platform.architecture == $arch)' \
    <<< "$manifest" >/dev/null || { echo "Image is missing linux/$arch." >&2; exit 1; }
done

# A slow or delayed older main run may still publish its exact commit for deployment.
# It must not move edge backward. The caller holds the same image lock through this check and push.
current_main=""
if [[ "${GITHUB_REF:-}" == refs/heads/main ]]; then
  current_main="$(git ls-remote --exit-code origin refs/heads/main | cut -f1)"
  [[ "$current_main" =~ ^[a-f0-9]{40}$ ]] || { echo "Could not resolve main." >&2; exit 1; }
fi
tag_args=()
first_tag=""
while IFS= read -r tag; do
  [[ -n "$tag" ]] || continue
  if [[ "$tag" == "$IMAGE:edge" && "$current_main" != "${GITHUB_SHA:?}" ]]; then
    continue
  fi
  tag_args+=(-t "$tag")
  [[ -n "$first_tag" ]] || first_tag="$tag"
done <<< "${TAGS:?}"
[[ -n "$first_tag" ]] || { echo "No image tags to publish." >&2; exit 1; }
# Git tags created by the desktop release's GITHUB_TOKEN do not trigger tag workflows.
release_tag=""
if [[ -n "${BONDBOT_BEFORE:-}" && "$BONDBOT_BEFORE" != 0000000000000000000000000000000000000000 ]]; then
  [[ "$BONDBOT_BEFORE" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid previous revision." >&2; exit 1; }
  git fetch --no-tags --depth=1 origin "$BONDBOT_BEFORE"
  version_file=apps/web/src/lib/bondbot-version.ts
  pattern='s/^export const BONDBOT_VERSION = "([^"]+)";$/\1/p'
  previous="$(git show "$BONDBOT_BEFORE:$version_file" | sed -En "$pattern")"
  version="$(sed -En "$pattern" "$version_file")"
  stable_version='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
  if ! [[ "$version" =~ $stable_version && "$previous" =~ $stable_version ]]; then
    echo "Could not resolve stable BondBot versions for this push." >&2
    exit 1
  fi
  if [[ "$version" != "$previous" ]]; then
    release_tag="$IMAGE:v$version"
    tag_args+=(-t "$release_tag")
    first_tag="$IMAGE:sha-${GITHUB_SHA:?}"
  fi
fi
docker buildx imagetools create "${tag_args[@]}" "${sources[@]}"
published_digest="$(docker buildx imagetools inspect "$first_tag" --format '{{.Manifest.Digest}}')"
[[ "$published_digest" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo "Published image has no digest." >&2; exit 1; }
if [[ -n "$release_tag" ]]; then
  release_digest="$(docker buildx imagetools inspect "$release_tag" --format '{{.Manifest.Digest}}')"
  [[ "$release_digest" == "$published_digest" ]] || { echo "Release tag points to a different digest." >&2; exit 1; }
fi
echo "digest=$published_digest" >> "${GITHUB_OUTPUT:?}"
