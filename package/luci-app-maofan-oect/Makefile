# Modified by the iStoreOS OECT project from MaoFan v1.3.1 (Apache-2.0).
# Combined upstream packages into the OECT APK.
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-maofan-oect
PKG_VERSION:=1.3.1
PKG_RELEASE:=24
PKG_LICENSE:=Apache-2.0

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-maofan-oect
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=MaoFan theme and dashboard for iStoreOS OECT
  DEPENDS:=@aarch64 +luci-base +luci-compat +luci-app-quickstart +ucode +ucode-mod-fs +ucode-mod-ubus +ucode-mod-uci +rpcd
endef

define Package/luci-app-maofan-oect/conffiles
/etc/config/maofan
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) ./src/* $(PKG_BUILD_DIR)/
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_CPPFLAGS) $(TARGET_LDFLAGS) \
		-Os -Wall -Wextra -o $(PKG_BUILD_DIR)/maofan-stun $(PKG_BUILD_DIR)/maofan-stun.c
endef

define Package/luci-app-maofan-oect/install
	$(CP) ./files/* $(1)/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/maofan-stun $(1)/usr/libexec/maofan-stun
endef

define Package/luci-app-maofan-oect/preinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
if [ -f /etc/config/maofan ]; then
    umask 077
    mkdir -p /etc/maofan
    cp -p /etc/config/maofan /etc/maofan/package-config.backup || exit 1
fi
exit 0
endef

define Package/luci-app-maofan-oect/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
if [ -f /etc/maofan/package-config.backup ]; then
    cp -p /etc/maofan/package-config.backup /etc/config/maofan || exit 1
    rm -f /etc/maofan/package-config.backup
fi
/usr/libexec/maofan-install
/etc/init.d/maofan-collector enable
/etc/init.d/maofan-collector restart
/etc/init.d/rpcd reload
rm -f /tmp/luci-indexcache.*.json
exit 0
endef

$(eval $(call BuildPackage,luci-app-maofan-oect))
