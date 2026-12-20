# modified by jjm2473
# 1. keep overlay partition when upgrade
# 2. reset rom uuid in ext_overlay (aka sandbox mode) when upgrade (stage2:istoreos_pre_upgrade)

REQUIRE_IMAGE_METADATA=1
OVERLAY_PART=${OVERLAY_PART:-3}

# OEC uses a GPT image with a separate persistent userdata partition.
# Reject layouts other than the original OEC layout before any block writes.
oec_prepare_image() (
	local image="$1" raw="$2" map="/tmp/partmap.${2##*/}"
	local part start size expected_start expected_size name diskdev
	set -o pipefail
	[ "$(board_name)" = 'onething,oec' ] || return 1
	export_bootdevice && export_partdevice diskdev 0 || return 1
	[ "$diskdev" = mmcblk0 ] || return 1
	[ "$(cat /sys/class/block/mmcblk0/queue/logical_block_size)" = 512 ] || return 1
	# fwtool validates and removes the trailer before gzip checks its CRC.
	fwtool -T -i /dev/null "$image" | gzip -dc > "$raw" || return 1
	[ "$(get_magic_gpt "$raw")" = 'EFI PART' ] || return 1
	[ "$(wc -c < "$raw")" -ge 490733568 ] || return 1
	# The upstream parser expects the standard primary GPT entry table.
	[ "$(hexdump -v -s 584 -n 16 -e '16/1 "%02x"' "$raw")" = 02000000000000008000000080000000 ] || return 1
	get_partitions "$raw" "${raw##*/}" || return 1
	[ -s "$map" ] || return 1
	[ "$(wc -l < "$map")" -eq 7 ] || return 1
	while read -r part start size; do
		case "$part" in
			1) expected_start=16384; expected_size=8192; name=uboot;;
			2) expected_start=24576; expected_size=8192; name=misc;;
			3) expected_start=32768; expected_size=262144; name=boot;;
			4) expected_start=294912; expected_size=8192; name=env;;
			5) expected_start=303104; expected_size=131072; name=kernel_op;;
			6) expected_start=434176; expected_size=524288; name=rootfs;;
			7) expected_start=958464; expected_size=4194304; name=userdata;;
			*) return 1;;
		esac
		[ "$start" = "$expected_start" ] && [ "$size" = "$expected_size" ] || return 1
		[ "$(cat /sys/class/block/mmcblk0p$part/start)" = "$start" ] || return 1
		[ "$(cat /sys/class/block/mmcblk0p$part/size)" = "$size" ] || return 1
		grep -qx "PARTNAME=$name" "/sys/class/block/mmcblk0p$part/uevent" || return 1
		[ -b "/dev/mmcblk0p$part" ] || return 1
	done < "$map"
	[ "$(hexdump -v -s 222298112 -n 4 -e '4/1 "%02x"' "$raw")" = 68737173 ] || return 1
	v 'OEC GPT layout matches; planned writes: mmcblk0p5 (64 MiB), mmcblk0p6 (256 MiB).'
)

oec_check_image() (
	local raw
	raw="$(busybox mktemp /tmp/oec-image.XXXXXX)" || return 74
	trap 'rm -f "$raw" "/tmp/partmap.${raw##*/}"' EXIT
	oec_prepare_image "$1" "$raw" || { v 'OEC image validation failed; refusing upgrade.'; return 74; }
)

oec_write_partitions() {
	local raw="$1" kernel_target="$2" rootfs_target="$3"
	dd if="$raw" of="$kernel_target" bs=1M skip=148 count=64 conv=fsync || return 1
	dd if="$raw" of="$rootfs_target" bs=1M skip=212 count=256 conv=fsync || return 1
}

oec_do_upgrade() (
	local raw
	[ -n "$UPGRADE_BACKUP" ] || { v 'OEC in-system upgrade requires keeping settings.'; return 1; }
	raw="$(busybox mktemp /tmp/oec-image.XXXXXX)" || return 1
	trap 'rm -f "$raw" "/tmp/partmap.${raw##*/}"' EXIT
	oec_prepare_image "$1" "$raw" || return 1
	# Only the two system partitions are rewritten; the existing GPT and its UUIDs stay intact.
	oec_write_partitions "$raw" /dev/mmcblk0p5 /dev/mmcblk0p6 || return 1
	sync
)

platform_check_image() {
	if [ "$(board_name)" = onething,oec ]; then
		oec_check_image "$1"
		return $?
	fi
	local diskdev partdev diff

	export_bootdevice && export_partdevice diskdev 0 || {
		v "Unable to determine upgrade device"
		return 1
	}
	[ "$SAVE_CONFIG" -eq 1 ] && return 0

	get_partitions "/dev/$diskdev" bootdisk

	#extract the boot sector from the image
	get_image "$@" | dd of=/tmp/image.bs count=1 bs=512b 2>/dev/null

	get_partitions /tmp/image.bs image

	#compare tables
	diff="$(grep -F -x -v -f /tmp/partmap.bootdisk /tmp/partmap.image)"

	rm -f /tmp/image.bs /tmp/partmap.bootdisk /tmp/partmap.image

	if [ -n "$diff" ]; then
		v "Partition layout has changed. Full image will be written."
		ask_bool 0 "Abort" && exit 1
		return 0
	fi
}

platform_do_upgrade() {
	if [ "$(board_name)" = onething,oec ]; then
		oec_do_upgrade "$1" || exit 1
		return 0
	fi
	local diskdev partdev diff

	export_bootdevice && export_partdevice diskdev 0 || {
		v "Unable to determine upgrade device"
		return 1
	}

	sync

	if [ "$UPGRADE_OPT_SAVE_PARTITIONS" = "1" -o -n "$UPGRADE_BACKUP" ]; then
		[ -n "$UPGRADE_BACKUP" ] || get_partitions "/dev/$diskdev" bootdisk

		#extract the boot sector from the image
		get_image "$@" | dd of=/tmp/image.bs count=1 bs=512b

		get_partitions /tmp/image.bs image

		if [ -n "$UPGRADE_BACKUP" ]; then
			#keep overlay partition when upgrade
			diff=
		else
			#compare tables
			diff="$(grep -F -x -v -f /tmp/partmap.bootdisk /tmp/partmap.image)"
		fi
	else
		diff=1
	fi

	if [ -n "$diff" ]; then
		grep /overlay /proc/mounts > /dev/null && {
			/bin/mount -o noatime,remount,ro /overlay
			/usr/bin/umount -R -d -l /overlay 2>/dev/null || /bin/umount -l /overlay
		}

		get_image "$@" | dd of="/dev/$diskdev" bs=4096 conv=fsync

		# Separate removal and addtion is necessary; otherwise, partition 1
		# will be missing if it overlaps with the old partition 2
		partx -d - "/dev/$diskdev"
		partx -a - "/dev/$diskdev"

		return 0
	fi

	. /lib/functions.sh
	local board=$(board_name)
	case $board in
		onething,oec)
			OVERLAY_PART=7
			;;
	esac

	#iterate over each partition from the image and write it to the boot disk
	while read part start size; do
		if [ -n "$UPGRADE_BACKUP" -a "$part" -ge "$OVERLAY_PART" ]; then
			v "Skip partition $part >= $OVERLAY_PART when upgrading"
			continue
		fi
		if export_partdevice partdev $part; then
			v "Writing image to /dev/$partdev..."
			if [ "$part" -eq "$OVERLAY_PART" ]; then
				echo "RESET000" | dd of="/dev/$partdev" bs=512 count=1 conv=sync,fsync 2>/dev/null
			else
				get_image "$@" | dd of="/dev/$partdev" ibs="512" obs=1M skip="$start" count="$size" conv=fsync
			fi
		else
			v "Unable to find partition $part device, skipped."
		fi
	done < /tmp/partmap.image

	#copy partition uuid
	v "Writing new UUID to /dev/$diskdev..."
	get_image "$@" | dd of="/dev/$diskdev" bs=1 skip=440 count=4 seek=440 conv=fsync
}
