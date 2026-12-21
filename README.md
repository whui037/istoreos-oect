# iStoreOS for OECT

基于 [`istoreos/istoreos` 官方 25.12 分支](https://github.com/istoreos/istoreos/tree/istoreos-25.12) 构建网心云 OEC / OEC-Turbo（RK3566，设备标识 `onething,oec`）的专用固件。目标是保持原有 eMMC 分区和配置，并将后台升级修复直接编译进只读系统分区。

**当前状态：开发候选版本。** 原作者 25.12.5 → 25.12.6 的保留配置升级已在实机成功验证；本项目重新编译的新固件尚未完成首次实机启动验证。构建产物为同一个 `sysupgrade.img.gz` 镜像，包含原作者固件的完整引导区域、U-Boot 和环境，供 OEC/OECT 线刷及现有 iStoreOS 系统的保留配置升级使用。线刷应沿用原作者固件适用的刷机方式，解压为 IMG 后使用对应刷机工具，线刷会重置原有配置。首次线刷和实际启动仍需实机验证。第一轮保留配置迁移前确认当前设备已经安装已验证的 OEC 升级补丁，并先执行 `sysupgrade -T`。

## GitHub Actions

工作流位于 `.github/workflows/build-oect.yml`。

- 推送到 `main` 并更改设备适配、配置或构建脚本时自动编译。
- `Actions → Build OECT iStoreOS → Run workflow` 可手动启动，留空 `upstream_ref` 使用初始固定版本。也可传入官方分支或提交 SHA。
- 周一 UTC 03:15 自动同步测试官方 `istoreos-25.12` 分支。若核心平台脚本或适配补丁上下文变更，构建会停止，等待重新审核。
- 绿色构建完成后，在该次 Actions 运行页面下载 `oect-istoreos-<run_number>` artifact，内含固件、SHA-256、设备元数据、构建配置及源码版本记录。若生成了内核模块 APK，也一同归档。
- 工作流不会触碰或连接任何真实路由器，也不会发布 GitHub Release。首次构建可能需要数小时。
- Actions 缓存下载的源码包、主机工具与交叉编译工具链，并保留最多 2 GiB 的 ccache 编译对象。工具链仅在上游提交、实际构建配置及 Runner 环境完全匹配时复用；源码包与 ccache 可在版本间增量复用。下载和工具链完成后立即保存缓存，即使后续固件编译失败也可用于下次构建。

初次构建固定官方提交 `d981564d7e2fd77612a948f983dc4815c374f888`（2026-12-03，25.12.6）。Feed 使用官方 Rockchip 配置并记录每次实际提交，因上游 feed 可更新，重复构建同一官方源码提交不保证产生完全相同的字节。

## 项目结构

| 路径 | 职责 |
| --- | --- |
| `device/rk3566-oec.dts` | OEC 设备树，依据原作者公开固件内 DTB 反编译得到 |
| `device/oec.mk` | Rockchip/armv8 新设备定义、内核与 FAT 镜像构建、sysupgrade 元数据 |
| `device/oec-boot-prefix.img.gz` | 原作者公开固件的前 148 MiB 压缩副本，包含 GPT、引导程序和 U-Boot 环境 |
| `device/oec.bootscript` | 原厂兼容 U-Boot 的启动脚本（沿用官方 RK3568 legacy 启动逻辑，与已验证的 OEC 25.12.6 一致） |
| `device/platform.sh` | 在实机上验证过的保留配置升级脚本 |
| `patches/01-oec-overlay.patch` | 将 OEC overlay 修改为 p7，避免默认 p3 被当成配置分区，并跳过 p1 的文件系统挂载 |
| `config/oec.seed` | 以官方 R3S/Rockchip 构建 seed 为基线，选中 OEC 单机型，保留 iStoreOS 常用功能 |
| `scripts/oec-image.py` | 生成及检查 OEC GPT 镜像，验证 GPT CRC、目标分区、文件系统及固件元数据 |
| `scripts/build.sh` | 下载源、安装 feed、编译、验证并导出构建产物 |
| `package/luci-app-maofan-oect/` | MaoFan 默认主题、首页模块、RPC 后端和独立 APK 打包源码 |

## 分区及升级机制

| eMMC 分区 | 起始 LBA | 扇区数 | 用途 | 升级行为 |
| --- | ---: | ---: | --- | --- |
| p1 | 16384 | 8192 | uboot | 保留 |
| p2 | 24576 | 8192 | misc | 保留 |
| p3 | 32768 | 262144 | boot（预留） | 保留 |
| p4 | 294912 | 8192 | env | 保留 |
| p5 | 303104 | 131072 | kernel_op，64 MiB FAT16 | 更新 |
| p6 | 434176 | 524288 | rootfs，256 MiB SquashFS | 更新 |
| p7 | 958464 | 4194304 | userdata，2 GiB ext4 | 保留 |

生成镜像沿用原作者固件从 LBA 0 至 p5 起始之前的全部数据，包括主要 GPT、引导保留区、U-Boot 和环境；p5、p6 使用自行编译的内核及 rootfs，p7 起始保留原作者的恢复出厂标记。线刷使用这些引导数据启动系统。后台保留配置升级时，升级脚本只向现有设备 p5、p6 写入相应分区，并验证布局和镜像长度等条件。现有 GPT、PARTUUID、p1–p4、p7 及独立 SATA 磁盘均不写入。这样补丁在本项目的 `/rom` 内，恢复出厂设置后仍然存在。

首次迁移需确保原配置和完整备份可用。构建成功仅表示通过静态检查，仍需在用户明确授权后做 `sysupgrade -T` 和首次实际升级，再核对系统版本、网络、存储、服务及恢复出厂行为。第三方软件尤其 kmod 需匹配当前内核 ABI。

## OECT LED 指示灯

固件内置 `luci-app-oect-led`。在 LuCI 的「服务 → OECT LED」可选择手动、系统状态或关闭三种工作模式，以及跨午夜定时熄灯。手动模式可设置颜色和常亮或呼吸灯效，默认绿色常亮。系统状态模式可分别为正常、CPU、内存、磁盘和温度状态设置颜色及常亮或呼吸灯效。呼吸灯以 GPIO 软件 PWM 实现渐亮渐暗。保存并应用设置后生效。配置位于 `/etc/config/oect-led`，可随系统配置备份迁移。系统状态模式监控系统温度、CPU、内存、系统根目录以及当前已挂载的 SATA/USB 数据盘容量，容量超限默认显示粉色，可自定义颜色。未挂载或已移除的硬盘不会触发报警。网络检测默认关闭，启用后通过 Ping 检测目标 IPv4 地址，连续 10 次失败才触发网络异常提醒，任意一次成功即清零。网络异常颜色和灯效可设置，默认白色呼吸。

设置页右侧状态卡每三秒刷新实际运行模式、当前灯光颜色、灯效和告警原因，同时展示已生效的夜间熄灯时段及各项灯光规则。夜间熄灯时仍显示已生效的工作模式，并说明熄灯原因。

## MaoFan 默认主题

固件内置 `luci-app-maofan-oect`，首次启动及恢复出厂时自动启用 MaoFan 主题，并将仪表盘设为 LuCI 默认首页。原 iStoreOS QuickStart 首页可从「状态 → 状态」访问。仪表盘包含磁盘信息、存储服务、下载服务及系统信息模块。

插件与固件使用同一份 [MaoFan 源码](package/luci-app-maofan-oect)。界面和后台功能可以独立打包为 APK 进行升级，无需重新编译固件，具体流程见 [插件维护文档](package/luci-app-maofan-oect/README.md)。

MaoFan 定制插件基于 [上游 MaoFan v1.3.1](https://github.com/huladabang/luci-theme-maofan/tree/fbabd51c0ca6ea7e7c735fe9aee7444c1ab93b11)，采用 Apache-2.0 许可证。项目保留原版权和署名，并在修改文件中标明 OECT 修改。详见 [许可证及修改声明](package/luci-app-maofan-oect/README.md#许可证与修改声明)。

固件构建验证将检查插件是否安装、主题及仪表盘文件是否完整，并将为当前目标编译的 APK 放在构建产物的 `luci-packages/` 中。

## Linux 本地构建

推荐 GitHub 托管的 Ubuntu 24.04 x86-64 runner。如果使用本地 Ubuntu，安装 workflow 中列出的依赖，使用普通用户在具备足够空间的目录执行：

```bash
./scripts/build.sh
```

可用 `OEC_UPSTREAM_REF` 指定官方源码提交，`OEC_BUILD_DIR` 指定新的构建目录，`OEC_JOBS` 控制并行度。构建结果输出在 `.build/artifacts/`；重复构建使用新的构建目录。

## 来源及实机记录

- [官方 iStoreOS 源码](https://github.com/istoreos/istoreos)
- [官方 Rockchip R3S 构建 seed](https://fw0.koolcenter.com/iStoreOS/r3s/config.seed) 和 [feeds.conf](https://fw0.koolcenter.com/iStoreOS/r3s/feeds.conf)
- [原作者 OEC/OECT 发布帖](https://www.koolcenter.com/t/topic/4717) 和 [固件目录](https://fw.koolcenter.com/iStoreOS/alpha/oec/)
- [Armbian OEC 硬件适配参考](https://github.com/ophub/amlogic-s9xxx-armbian/pull/2736)

原作者公开的 `istoreos-25.12.6-2026120415-oec-squashfs-sysupgrade.img.gz` SHA-256 为 `91881e9ff7fd6ee644e9ded1a0354880e977531cd0e3a3489ed165b12fa64e93`。该镜像的 OEC DTB 经反编译并重新编译后，SHA-256 完全相同（`fb9894ceaca3e5d411f9bac4e22f9baa1aaadf2ea9b6a0a45bc0a3f5edf6b029`）。设备树来自公开固件的静态内容，未使用实机个人配置。使用者应遵守上游各组件的许可。内置升级脚本 SHA-256 为 `6938707e5ba8510d56478ae3ad0a961d043d1e7d648209142df9090094d33cdd`。

引导模板从同一公开镜像解压后提取前 155189248 字节（148 MiB），再以 gzip 压缩保存。解压后的 SHA-256 为 `e95049b07f0f7e8d9162cc9069a5e84a454dadb547ab078cca3d9ceb2f1638a2`，打包及产物校验均验证该哈希。该范围结束于 p5 起始位置，未包含原作者 rootfs 或 userdata。

2026-12-19，当前 OECT 实机从 25.12.5-2026091117 / 6.12.94 保留配置升级至原作者 25.12.6-2026120415 / 6.12.112。SSH、Web、QuickStart、DNS 与 Docker 恢复，原分区 UUID 及 `/overlay` 保持，升级脚本也成功保留。该记录验证了升级机制；本项目自编译产物等待 CI 和实机验证。
