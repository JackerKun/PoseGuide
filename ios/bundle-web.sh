#!/bin/sh
set -eu

source_root=$(CDPATH= cd "$SRCROOT/.." && pwd)
destination="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/Web"
mediapipe="$SRCROOT/.cache/mediapipe-1.2.3"

if [ ! -f "$mediapipe/.ready" ]; then
  printf '%s\n' 'error: Run ios/prepare-mediapipe.sh to provision the offline MediaPipe assets.' >&2
  exit 1
fi

mkdir -p "$destination"
for file in index.html reader.html coach.html collections.html manifest.webmanifest sw.js; do
  cp "$source_root/$file" "$destination/$file"
done
for directory in css js data assets; do
  mkdir -p "$destination/$directory"
  /usr/bin/rsync -a --delete --exclude='.DS_Store' --exclude='._*' \
    "$source_root/$directory/" "$destination/$directory/"
done

mkdir -p "$destination/assets/vendor/tasks-vision" "$destination/assets/wasm" "$destination/assets/models"
cp "$mediapipe/vision_bundle.mjs" "$mediapipe/MediaPipe-LICENSE.txt" "$destination/assets/vendor/tasks-vision/"
/usr/bin/rsync -a "$mediapipe/wasm/" "$destination/assets/wasm/"
cp "$mediapipe/pose_landmarker_lite.task" "$destination/assets/models/"
