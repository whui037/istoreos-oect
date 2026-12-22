#!/usr/bin/env bash
# Run on an x86_64 Linux host with the OpenWrt build dependencies installed.
set -euo pipefail
project=$(cd -- "$(dirname -- "$0")/.." && pwd)
# shellcheck source=../config/upstream.env
source "$project/config/upstream.env"
build_dir=${OEC_BUILD_DIR:-$project/.build}
jobs=${OEC_JOBS:-$(nproc)}
phase=${1:-all}
case "$phase" in all|prepare|download|toolchain|firmware) ;; *) echo "Unknown build phase: $phase" >&2; exit 2 ;; esac
if [[ "$phase" == all || "$phase" == prepare ]]; then
    if [[ -e "$build_dir" ]]; then
        echo "Build directory already exists: $build_dir. Use a fresh directory." >&2
        exit 1
    fi
    mkdir -p "$build_dir"
    build_dir=$(cd "$build_dir" && pwd)
    src="$build_dir/istoreos"
    git init -q "$src"
    git -C "$src" remote add origin "$UPSTREAM_URL"
    python3 "$project/scripts/upstream.py" "$src" "${OEC_UPSTREAM_REF:-}"
    "$project/scripts/prepare-source.sh" "$src"
    cd "$src"
    ./scripts/feeds update -a
    git -C feeds/packages apply --check "$project/patches/02-nfs-dual-version.patch"
    git -C feeds/packages apply "$project/patches/02-nfs-dual-version.patch"
    ./scripts/feeds install -a
    # WeeChat is not selected in this firmware. Its upstream LuCI metadata
    # currently generates a recursive Kconfig dependency even when unselected.
    if [[ -L package/feeds/luci/luci-app-weechat ]]; then
        unlink package/feeds/luci/luci-app-weechat
    fi
    # Start configuration from the original seed after feed scanning.
    cp "$project/config/oec.seed" .config
    build_version=$(TZ=Asia/Shanghai date +%Y%m%d%H)
    sed -i "s/^CONFIG_VERSION_CODE=.*/CONFIG_VERSION_CODE=\"$build_version\"/" .config
    mkdir -p logs
    make defconfig 2>&1 | tee logs/defconfig.log
    if grep -Eq 'recursive dependency detected|(^|:)error:' logs/defconfig.log; then
        echo 'Kconfig reported an error; refusing to continue with an incomplete configuration.' >&2
        exit 1
    fi
    for opt in CONFIG_TARGET_rockchip_armv8_DEVICE_onething_oec CONFIG_TARGET_ROOTFS_SQUASHFS CONFIG_PACKAGE_quickstart CONFIG_PACKAGE_luci-app-quickstart CONFIG_PACKAGE_luci-app-store CONFIG_PACKAGE_dockerd CONFIG_PACKAGE_kmod-ata-ahci-dwc CONFIG_PACKAGE_luci-app-oect-led; do
        grep -qx "$opt=y" .config || { echo "Required build option lost: $opt" >&2; exit 1; }
    done
    # The OEC/OECT RK3566 device tree has no HDMI receiver.
    if grep -Eq '^CONFIG_PACKAGE_kmod-rockchip-hdmirx=[ym]$' .config; then
        echo 'HDMI RX must be disabled for OEC/OECT.' >&2
        exit 1
    fi
    if grep -Eq '^CONFIG_PACKAGE_kmod-drm-rockchip=[ym]$' .config; then
        echo 'Rockchip DRM must be disabled for OEC/OECT.' >&2
        exit 1
    fi
    grep -qx 'CONFIG_TARGET_KERNEL_PARTSIZE=64' .config
    grep -qx 'CONFIG_TARGET_ROOTFS_PARTSIZE=256' .config
    grep -qx "CONFIG_VERSION_CODE=\"$build_version\"" .config
    python3 "$project/scripts/provenance.py" record
    if [[ "$phase" == prepare ]]; then exit 0; fi
else
    build_dir=$(cd "$build_dir" && pwd)
    src="$build_dir/istoreos"
    cd "$src"
    [[ -s .config ]] || { echo 'Run the prepare phase first.' >&2; exit 1; }
    python3 "$project/scripts/provenance.py" check
fi

if [[ "$phase" == all || "$phase" == download ]]; then
    make download -j8
    if [[ "$phase" == download ]]; then exit 0; fi
fi

if [[ "$phase" == all || "$phase" == toolchain ]]; then
    make -j"$jobs" prepare V=s || make -j1 prepare V=s
    python3 "$project/scripts/provenance.py" check
    if [[ "$phase" == toolchain ]]; then exit 0; fi
fi

make -j"$jobs" V=s || make -j1 V=s

out="$build_dir/artifacts"
mkdir -p "$out"
shopt -s nullglob
images=(bin/targets/rockchip/armv8/*onething_oec*squashfs-sysupgrade.img.gz)
[[ ${#images[@]} == 1 ]] || { echo "Expected exactly one OECT image, got ${#images[@]}" >&2; exit 1; }
image=${images[0]}
# Use OpenWrt's own tool to validate metadata and our independent image parser.
staging_dir/host/bin/fwtool -i "$out/metadata.json" "$image"
python3 "$project/scripts/oec-image.py" verify "$image" --extract "$build_dir/verify"
python3 "$project/scripts/firmware-space.py" "$build_dir/verify" "$image" | tee "$out/firmware-space.md"
rootfs="$build_dir/verify/rootfs.squashfs"
unsquashfs -cat "$rootfs" lib/upgrade/platform.sh > "$build_dir/embedded-platform.sh"
cmp "$project/device/platform.sh" "$build_dir/embedded-platform.sh"
unsquashfs -cat "$rootfs" lib/functions/istoreos-boot.sh > "$build_dir/embedded-boot.sh"
grep -q 'OVERLAY_PART=7' "$build_dir/embedded-boot.sh"
unsquashfs -cat "$rootfs" etc/openwrt_release > "$out/openwrt_release"
unsquashfs -cat "$rootfs" etc/oect-source-revisions > "$build_dir/embedded-revisions"
python3 "$project/scripts/provenance.py" verify
unsquashfs -cat "$rootfs" lib/apk/db/installed > "$build_dir/installed"
for pkg in quickstart luci-app-quickstart luci-app-store dockerd luci-app-oect-led nfs-kernel-server nfs-utils; do grep -qx "P:$pkg" "$build_dir/installed"; done
unsquashfs -cat "$rootfs" etc/init.d/nfsd > "$build_dir/embedded-nfsd.sh"
cmp feeds/packages/net/nfs-kernel-server/files/nfsd.v3.init "$build_dir/embedded-nfsd.sh"
unsquashfs -cat "$rootfs" usr/sbin/nfsdcld > "$build_dir/embedded-nfsdcld"
[[ -s "$build_dir/embedded-nfsdcld" ]]
if grep -qx 'P:kmod-drm-rockchip' "$build_dir/installed"; then
    echo 'Rockchip DRM must not be installed in the OEC/OECT firmware.' >&2
    exit 1
fi
for file in usr/sbin/oect-led usr/sbin/oect-led-breathe usr/sbin/oect-led-disks etc/init.d/oect-led usr/share/luci/menu.d/luci-app-oect-led.json www/luci-static/resources/view/oect-led.js www/luci-static/resources/oect-led/status.js www/luci-static/resources/oect-led/status.css; do
    unsquashfs -cat "$rootfs" "$file" > "$build_dir/embedded-led"
    cmp "$project/package/luci-app-oect-led/files/$file" "$build_dir/embedded-led"
done
mcopy -i "$build_dir/verify/kernel.fat" ::rockchip.dtb "$build_dir/embedded.dtb"
[[ $(fdtget -t s "$build_dir/embedded.dtb" / compatible) == 'onething,oec rockchip,rk3566' ]]
[[ $(fdtget -t s "$build_dir/embedded.dtb" / model) == '网心云 OEC Turbo' ]]
mcopy -i "$build_dir/verify/kernel.fat" ::boot.scr "$build_dir/embedded-boot.scr"
strings "$build_dir/embedded-boot.scr" | grep -F 'root=PARTUUID=' >/dev/null
cp "$image" "$out/"
cp .config "$out/config.buildinfo"
cp feeds.conf "$out/feeds.conf"
for file in bin/targets/rockchip/armv8/*manifest bin/targets/rockchip/armv8/profiles.json bin/targets/rockchip/armv8/version.buildinfo; do
    [[ -f "$file" ]] && cp "$file" "$out/"
done
cp "$build_dir/source-revisions.txt" "$out/"
# Retain matching kmods for this custom kernel ABI, when emitted by the build.
mkdir -p "$out/kernel-packages"
find bin/targets/rockchip/armv8/packages -type f -name 'kmod-*.apk' -exec cp {} "$out/kernel-packages/" \; 2>/dev/null || true
(cd "$out" && sha256sum -- *.img.gz > SHA256SUMS)
echo "Build and static image validation complete: $out"
