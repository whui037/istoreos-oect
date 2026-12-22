# iStoreOS for OECT

默认使用 [iStoreOS 官方仓库](https://github.com/istoreos/istoreos) 最新稳定分支的最新提交，构建网心云 OEC / OEC-Turbo（RK3566，设备标识 `onething,oec`）的专用固件。目标是保持原有 eMMC 分区和配置，并将后台升级修复直接编译进只读系统分区。

## GitHub Actions

工作流位于 `.github/workflows/build-oect.yml`。

- 在 `Actions → Build OECT iStoreOS → Run workflow` 手动启动构建。每次启动时自动选版，推送代码和上游发布均不会触发构建，也未设置定时任务。
- 留空 `upstream_ref` 时，按版本从高到低检查名称严格匹配 `istoreos-YY.MM` 的官方分支。项目以源码 `include/version.mk` 中的默认版本号为判断依据，选择首个版本为同系列 `YY.MM.N` 的分支，锁定查询时的最新提交。开发分支、RC 和快照版不参与自动构建。分支最新提交可能包含正式发布后合入的改动。
- 需要指定版本时，填写官方分支名（如 `istoreos-25.12`）、标签或完整提交 SHA（如原固定基线 `d981564d7e2fd77612a948f983dc4815c374f888`）。手动指定时跳过自动筛选。若自动选版失败或 OECT 适配检查未通过，构建停止，不会改用旧基线。
- 绿色构建完成后，在该次 Actions 运行页面下载 `oect-istoreos-<run_number>` artifact，内含固件、SHA-256、设备元数据、构建配置及源码版本记录。若生成了内核模块 APK，也一同归档。
- 工作流不会触碰或连接任何真实路由器，也不会发布 GitHub Release。首次构建可能需要数小时。
- 工具链和最多 2 GiB 的 ccache 编译对象按上游版本记录、全部 Feed 提交、补丁、Feed 配置、源码准备脚本、Runner 镜像、工作目录和构建配置隔离。配置摘要只忽略按小时生成的 `CONFIG_VERSION_CODE`。下载缓存仍可跨版本复用。缓存恢复后由 Make 判断哪些依赖需要重建，构建脚本不再刷新编译时间戳。
- Actions 运行摘要显示工具链缓存命中情况，以及 prepare、download、toolchain、firmware 四个阶段的耗时和退出码。合计不含 Runner 初始化、缓存传输和产物上传。固件产物中的 `firmware-space.md` 记录升级包大小、p5 FAT16 和 p6 SquashFS 的占用及余量。

Actions 摘要记录选版方式、上游引用、源码版本和实际提交 SHA。构建准备阶段将上游及所有 Feed 的完整提交写入 `source-revisions.txt`，同时内置到固件的 `/etc/oect-source-revisions`。导出前重新读取 Git 提交并比对镜像内的记录，再核对固件元数据和 `/etc/openwrt_release` 中的版本、修订号和构建时间。校验失败会阻止固件上传。Feed 可能更新，同一上游提交的多次构建仍可能产生不同的固件。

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

## Linux 本地构建

推荐 GitHub 托管的 Ubuntu 24.04 x86-64 runner。如果使用本地 Ubuntu，安装 workflow 中列出的依赖，使用普通用户在具备足够空间的目录执行：

```bash
./scripts/build.sh
```

本地与 Actions 使用相同的自动选版规则。可用 `OEC_UPSTREAM_REF` 指定官方分支、标签或完整提交 SHA，例如 `OEC_UPSTREAM_REF=istoreos-25.12 ./scripts/build.sh`。用 `OEC_BUILD_DIR` 指定新的构建目录，`OEC_JOBS` 控制并行度。构建结果默认输出在 `.build/artifacts/`，重复构建使用新的构建目录。

## 来源

- [官方 iStoreOS 源码](https://github.com/istoreos/istoreos)
- [官方 Rockchip R3S 构建 seed](https://fw0.koolcenter.com/iStoreOS/r3s/config.seed) 和 [feeds.conf](https://fw0.koolcenter.com/iStoreOS/r3s/feeds.conf)
- [原作者 OEC/OECT 发布帖](https://www.koolcenter.com/t/topic/4717) 和 [固件目录](https://fw.koolcenter.com/iStoreOS/alpha/oec/)
- [Armbian OEC 硬件适配参考](https://github.com/ophub/amlogic-s9xxx-armbian/pull/2736)
