# SPDX-License-Identifier: GPL-2.0-only
# Reference loader and U-Boot are included for USB flashing.
define Build/oec-gpt
	$(RM) $@.fat
	mkfs.fat --invariant -n kernel -C $@.fat -S 512 65536
	mcopy -o -i $@.fat $@.boot/boot.scr $@.boot/kernel.img $@.boot/rockchip.dtb $@.boot/rockchip0.dtb ::/
	python3 $(TOPDIR)/scripts/oec-image.py pack --kernel $@.fat --rootfs $(IMAGE_ROOTFS) --output $@ --boot-prefix $(TOPDIR)/target/linux/rockchip/image/oec-boot-prefix.img.gz
	$(RM) $@.fat
endef

# Use the standard fwtool metadata, with no locally generated image signature.
# The existing installed firmware trusts different image signing keys.
define Build/oec-metadata
	echo $(call metadata_json) | fwtool -I - $@
	sha256sum $@ | cut -d' ' -f1 > $@.sha256sum
endef

define Device/onething_oec
  $(call Device/Legacy/rk3566,$(1))
  DEVICE_VENDOR := 网心云
  DEVICE_MODEL := OEC Turbo
  DEVICE_DTS := rk3568/rk3566-oec
  BOOT_SCRIPT := oec
  UBOOT_DEVICE_NAME :=
  KERNEL := kernel-bin
  DEVICE_PACKAGES += kmod-ata-ahci-dwc kmod-fs-vfat kmod-usb-storage
  SUPPORTED_DEVICES := onething,oec
  DEVICE_COMPAT_VERSION := 1.0
  IMAGE/sysupgrade.img.gz = boot-common-legacy | boot-script-legacy $$(BOOT_SCRIPT) | oec-gpt | gzip | oec-metadata
endef
TARGET_DEVICES += onething_oec
