#!/bin/sh
# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

set -eu
cd "$(dirname "$0")/../.."
python tools/avatars/avaia/build_model.py deploy/web/avatars/0.6.0
# Eva, Adam and Kai are one construction: the same skeleton, clips and
# wardrobe, each body sculpted from its own proportions. A still is generated
# for each published outfit and for every item a person can put on, so a
# picker never stands a swatch in for cloth nobody rendered.
for person in eva adam kai; do
    python tools/avatars/studio/build.py "$person" --output deploy/web/avatars/0.7.0 --version 0.7.0
done
python tools/avatars/preview.py --models eva adam kai --asset-dir deploy/web/avatars/0.7.0 --thumbnails deploy/web/avatars/0.7.0 --wardrobe
if [ -f tools/avatars/SHA256SUMS ]; then
    sha256sum --check tools/avatars/SHA256SUMS
fi
