include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-oect-led
PKG_VERSION:=1.2.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-or-later
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-oect-led
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=OECT RGB LED control
  DEPENDS:=+luci-base +lua +luci-lib-nixio +libuci-lua
endef

define Package/luci-app-oect-led/conffiles
/etc/config/oect-led
endef

define Build/Compile
endef

define Package/luci-app-oect-led/install
	$(CP) ./files/* $(1)/
endef

$(eval $(call BuildPackage,luci-app-oect-led))
