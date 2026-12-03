# Paperclip · 本地增强版

包含中文界面、Windows 托盘与应用窗口、讨论组、账号额度看板、人格成长和本机模型桥接。Paperclip 仍负责原生任务、权限、审批与执行调度。

## 软件与数据

软件保存在当前目录；默认运行数据放在相邻的 `<软件目录名>-data`。数据库、用户账号、凭据、消息、任务、Agent、Skill、人格和记忆都不属于软件源码，不随 Git 克隆迁移。山海等具体项目另行管理，安装本软件不要求存在山海项目。

| 位置 | 用途 |
| --- | --- |
| `server`、`ui`、`packages` | 主程序与共享组件 |
| `_local-run` | Windows 启动器及本机桥接源码 |
| `_local-run/plugin-sources` | 讨论组、人格成长、B站收件插件的唯一维护源 |
| `_local-run/deepseek-adapter` | 可选 DSH 适配器源码 |
| `_local-run/third-party/dsh-bili-whale` | 固定来源的B站读取依赖，保留上游许可 |
| `scripts/install-desktop.ps1` | 安装与构建入口 |
| 数据目录的 `desktop.local.json` | 当前电脑的模型工具位置和端口，不入 Git |
| `paperclip.local.json` | 可选的数据目录指针及覆盖设置，不入 Git |

## 在另一台 Windows 电脑安装

1. 安装 Node.js 24.11+ 及 Git for Windows。安装脚本使用 `package.json` 固定的 pnpm 版本，缺少时放入实例工具目录，不修改全局 pnpm。默认构建沿用本机CLI/ACP运行方式，不编译原生 Runner 二进制；需要原生 Runner 时安装 Rust 的 MSVC 工具链和 Visual Studio C++ Build Tools，并向安装脚本追加 `-NativeRunner`。
2. 克隆源码到任意本地目录；保留 `LICENSE`、锁文件及第三方许可，不复制 `node_modules`、旧数据目录或本机配置。
3. 双击 `Install-Paperclip.cmd`，或运行 `powershell -ExecutionPolicy Bypass -File scripts/install-desktop.ps1`。首次构建会安装锁定依赖及所需平台组件，耗时取决于网络与本机工具链；失败会停止，不伪报安装完成。需要桌面快捷方式时追加 `-CreateShortcut`。
4. 双击 `Start-Paperclip.cmd`。首次启动创建独立数据目录和随机服务密钥，在界面完成注册与初始化；不生成默认密码，不保存用户密码文件。通过托盘启动、停止或重启。
5. 根据需要登录本机 Codex、Antigravity、DSH 等入口，再创建组织、项目与角色。模型订阅和第三方登录不能靠复制软件继承。

可先运行 `scripts/install-desktop.ps1 -CheckOnly` 检查前置工具。`-SkipInstall`、`-SkipBuild` 仅供已安装依赖、已有构建结果的维护场景，不能替代新电脑的首次构建。

## 本机设置与插件

默认不需要修改路径。本机的模型工具位置、端口等保存在数据目录的 `desktop.local.json`。需要改变数据目录时，参考 `paperclip.local.example.json` 创建软件根目录的可选 `paperclip.local.json` 指针；也可用环境变量设置。两类配置均不填写 Token、Cookie 或密码。`dataDir` 必须位于软件目录之外。移动已使用的软件后，要指向原数据目录；不要把旧实例当作新实例初始化。

三个附带插件构建后，通过 Paperclip「系统插件」导入对应 `_local-run/plugin-sources/<插件>` 的本机目录。角色、汇报关系、Skill 分配及插件配置是新实例数据，按需创建；不自动携带旧团队，不自动开启定时任务或对外回复。

DSH 适配器通过「适配器」的本地包入口添加 `_local-run/deepseek-adapter`，需先安装并登录官方 DSH。默认查找当前用户 npm 全局目录；自定义位置写入本机设置的 `dshCli`。B站抽帧可配置 `ffmpegPath`，未配置时使用 PATH 的 ffmpeg；登录由用户在本机完成。

项目访问、Godot 和B站采集白名单在数据目录配置，默认没有授权。路径、策略文件及现有实例的兼容方式见 [_local-run/README.md](_local-run/README.md)。软件迁移不会复制权限或扩大读取范围。

## 提交 GitHub 前

运行 `node scripts/audit-software.mjs`，确认候选文件清单与扫描结果。需要干净的软件副本时运行 `node scripts/export-software.mjs --out <源码目录之外的新目录>`；导出只复制审核通过的 Git 候选文件，不复制运行数据与安装依赖。

建议使用私有仓库。不要整目录拖拽上传，也不要强制加入忽略文件。扫描用于发现常见秘密和已知本机材料，不能替代提交前检查差异。源码沿用上游 MIT 许可，第三方代码按随附许可使用。构建与开发的上游说明见 [README.md](README.md) 和 [doc/DEVELOPING.md](doc/DEVELOPING.md)。
