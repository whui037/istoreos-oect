# MaoFan 插件维护

- 所有 MaoFan 主题、仪表盘、菜单与后端改动均先修改本目录源码。不要直接修改旁路由中的已安装文件。
- 修改完成后递增 Makefile 中的 `PKG_RELEASE`，同步首页设置及页脚显示版本，运行 `python3 package/luci-app-maofan-oect/build.py` 生成 APK。
- 用户授权部署时，使用 `deploy.sh` 将 APK 安装至目标路由器。通过 APK 校验、已安装版本、源码文件哈希、菜单路由及 RPC 运行状态验证。
- 设备的 UCI 配置保留在设备上，不得复制到默认配置源码中。
- 修改 MaoFan 上游文件时，保留原版权及署名，并在文件内添加或保留 OECT 修改声明；新增第三方素材时记录来源及许可，并同步保留源码和 APK 中的 LICENSE、NOTICE。
