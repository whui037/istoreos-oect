#!/usr/bin/env bash
set -euo pipefail
project=$(cd -- "$(dirname -- "$0")/.." && pwd)
source_dir=$(cd -- "${1:?Usage: prepare-source.sh <iStoreOS source>}" && pwd)
cd "$source_dir"
[ -f target/linux/rockchip/image/legacy.mk ]
platform=target/linux/rockchip/armv8/base-files/lib/upgrade/platform.sh
expected=b5209808c46b5e15eb8c6978a8919ac0c29cbba6949f7dbed0f03c414edba614
actual=$(python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$platform")
[ "$actual" = "$expected" ] || { echo 'Upstream platform.sh changed; review the OEC integration before building.' >&2; exit 1; }
git apply --check "$project/patches/01-oec-overlay.patch"
if grep -q 'include oec.mk' target/linux/rockchip/image/armv8.mk; then
    echo 'Source already prepared. Start with a clean checkout.' >&2
    exit 1
fi
git apply "$project/patches/01-oec-overlay.patch"
install -m 644 "$project/device/platform.sh" "$platform"
install -m 644 "$project/device/rk3566-oec.dts" target/linux/rockchip/dts/rk3568/rk3566-oec.dts
install -m 644 "$project/device/oec.bootscript" target/linux/rockchip/image/legacy/oec.bootscript
install -m 644 "$project/device/oec.mk" target/linux/rockchip/image/oec.mk
install -m 644 "$project/device/oec-boot-prefix.img.gz" target/linux/rockchip/image/oec-boot-prefix.img.gz
printf '\ninclude oec.mk\n' >> target/linux/rockchip/image/armv8.mk
install -m 755 "$project/scripts/oec-image.py" scripts/oec-image.py
install -m 644 "$project/config/feeds.conf" feeds.conf
install -m 644 "$project/config/oec.seed" .config
cp -a "$project/package/luci-app-oect-led" package/
mkdir -p package/luci-app-maofan-oect
cp -a "$project/package/luci-app-maofan-oect/Makefile" \
    "$project/package/luci-app-maofan-oect/files" \
    "$project/package/luci-app-maofan-oect/src" package/luci-app-maofan-oect/
