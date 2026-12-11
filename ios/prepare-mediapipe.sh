#!/bin/sh
set -eu

module_root=$(CDPATH= cd "$(dirname "$0")" && pwd)
cache="$module_root/.cache"
destination="$cache/mediapipe-1.2.3"
mkdir -p "$cache"
if [ -f "$destination/.ready" ]; then exit 0; fi

staging=$(mktemp -d "$cache/mediapipe.XXXXXX")
trap 'rm -rf "$staging"' EXIT
cd "$staging"

curl --fail --location --silent --show-error --retry 2 -o tasks-vision.tgz \
  https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.2.3.tgz
curl --fail --location --silent --show-error --retry 2 -o pose_landmarker_lite.task \
  https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
curl --fail --location --silent --show-error --retry 2 -o MediaPipe-LICENSE.txt \
  https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/LICENSE

shasum -a 256 -c <<'CHECKSUMS'
469602650dab70256df387983ea44e85fa66020335bae85a54fa8fda062ca0a0  tasks-vision.tgz
59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a  pose_landmarker_lite.task
8707eef0533987efc5b155d64761eeb6e20793f50b9bd1a68dad1cf4719d0ed8  MediaPipe-LICENSE.txt
CHECKSUMS

tar -xzf tasks-vision.tgz package/vision_bundle.mjs package/wasm
cp pose_landmarker_lite.task MediaPipe-LICENSE.txt package/
touch package/.ready
if [ ! -e "$destination" ]; then mv package "$destination"; fi
