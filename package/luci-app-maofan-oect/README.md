# MaoFan for iStoreOS OECT

本项目以 MaoFan v1.3.1（上游提交 `fbabd51c0ca6ea7e7c735fe9aee7444c1ab93b11`）为基础，将 OECT 实机定制的主题、仪表盘及后台组件合并为一个 APK 插件 `luci-app-maofan-oect`。

上游项目 [huladabang/luci-theme-maofan](https://github.com/huladabang/luci-theme-maofan)，Apache-2.0。许可证及作者声明见 LICENSE、NOTICE。

## 许可证与修改声明

本插件是 iStoreOS OECT 项目基于 MaoFan v1.3.1 制作的独立定制版本。相对于上游，主要修改包括：

- 将主题、仪表盘、采集服务和 NAT 探测工具合并为适用于 iStoreOS 25.12 的 APK，并调整安装流程及默认设置。
- 适配 iStoreOS 菜单、QuickStart 入口、侧栏、登录页、品牌图标和响应式布局。
- 扩展首页的实时监控、磁盘信息、系统信息、存储及下载服务模块。
- 调整本地升级、版本显示及相关 RPC 集成。

修改过的上游源码文件均带有 OECT 修改声明，保留原版权及署名。源码和 APK 均随附 [Apache-2.0 许可证](LICENSE) 和 [NOTICE](NOTICE)，安装后位于 `/usr/share/maofan/`。本项目的定制代码同样采用 Apache-2.0 许可证。

iStoreOS 品牌图标取自 [iStoreOS 官网](https://site.istoreos.com/favicon.ico)。该品牌标识的权利归其权利人所有，适用独立的商标及素材授权。Apache-2.0 代码许可证并不授予该品牌的使用权。本定制版本由 iStoreOS OECT 项目维护。

## 源码结构

- `files/www/luci-static/maofan/`：主题、侧栏、登录页样式与脚本。
- `files/www/luci-static/resources/maofan/`：首页及磁盘、存储服务、下载服务、系统信息模块。
- `files/www/luci-static/resources/menu-maofan.js`：MaoFan 菜单渲染。
- `files/usr/share/luci/menu.d/`、`files/usr/lib/lua/luci/view/maofan/`：默认首页与「状态 → 状态」独立路由。
- `files/usr/share/maofan/`、`files/usr/libexec/rpcd/maofan`：RPC 后端、数据采集及网络状态。
- `files/etc/config/maofan`：原始默认配置，无实机私有设置。
- `src/maofan-stun.c`：上游 NAT 探测工具源码，`files/usr/libexec/maofan-stun` 为现有 ARM64 静态二进制。
- `Makefile`：OpenWrt SDK 构建定义及安装生命周期脚本。

QuickStart 仍作为 iStoreOS 依赖提供其页面和 API。插件通过自己的菜单、模板及主题渲染逻辑增加状态入口，安装时无需覆盖 QuickStart 原有文件。为确保自定义代码通过本地 APK 升级，图形界面的上游在线覆盖升级已关闭。

iStoreOS 固件构建默认选中此插件，首次启动的 `99-z-maofan-default` 初始化脚本启用 MaoFan 主题和采集服务。固件与独立 APK 共用本目录源码。

## 本地打包与安装

在本项目根目录运行：

```sh
python3 package/luci-app-maofan-oect/build.py
```

生成的 APK 位于插件目录 `package/luci-app-maofan-oect/.build/`，当前目标架构为 `aarch64_generic`。打包脚本仅使用 Python 标准库，不要求安装 SDK。APK 为本地未签名包，安装前由设备校验其完整性。

构建并部署到 OECT 旁路由：

```sh
package/luci-app-maofan-oect/deploy.sh -i ~/.ssh/istoreos-codex-ed25519 root@192.168.1.128
```

部署脚本通过 SSH 上传本地 APK，调用设备的 APK 包管理器校验和安装，再确认包及 RPC 接口。脚本可用于首次安装和后续版本升级。现有 MaoFan UCI 设置及当前选中的 LuCI 主题会在升级中保留，MaoFan 首页仅在选中 MaoFan 主题时启用。

后续修改先编辑本地 `files/`，递增 Makefile 中的 `PKG_RELEASE`（同时更新首页和页脚显示的 OECT 版本），然后重新打包、部署和验证。不要直接替换实机的 JS、CSS 或 Lua 文件。

## STUN 工具重建

普通界面修改可以复用已验证的 ARM64 静态二进制。修改 C 源码时可使用 Zig 0.13.0 交叉编译：

```sh
zig cc -target aarch64-linux-musl -Os -s -static -Wall -Wextra -Werror \
  -ffunction-sections -fdata-sections -Wl,--gc-sections \
  package/luci-app-maofan-oect/src/maofan-stun.c \
  -o package/luci-app-maofan-oect/files/usr/libexec/maofan-stun
```

也可将本目录放入匹配固件的 OpenWrt SDK，执行
`make package/luci-app-maofan-oect/compile V=s`，由 SDK 的目标编译器生成 STUN 工具及原生包。

## 验证

在旁路由上检查：

```sh
apk list --installed luci-app-maofan-oect
apk info -W /www/luci-static/resources/maofan/dashboard.js
/etc/init.d/maofan-collector running
ubus list maofan
```

浏览器刷新后检查 MaoFan 默认首页、状态子菜单、深浅色主题以及四个定制模块。
