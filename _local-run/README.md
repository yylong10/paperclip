# 桌面运行源码

本目录仅维护启动器、经授权的本机桥接和插件源。历史安装脚本、验收截图、补丁备份和运行副本不入 Git；可复用的软件不依赖这些材料。

`paths.mjs` 是 Node 与 PowerShell 共用的路径入口，从软件位置推导根目录；`paths.ps1` 调用该入口。本机设置维护在数据目录的 `desktop.local.json`；可用根目录的可选 `paperclip.local.json` 指向非默认数据目录，或用 `PAPERCLIP_ROOT`、`PAPERCLIP_DATA_ROOT`、`PAPERCLIP_CODEX_HOME` 覆盖位置。数据目录必须与软件目录分离。优先级为环境变量、根目录覆盖文件、数据目录设置、默认值。

本机配置还可指定 `dshCli`、`ffmpegPath`、`port`、`dbPort`。修改已有实例的端口须同步其服务配置及模型端点；默认是3100/54339。端口选项不自动迁移既有实例配置。

## 数据目录中的可选配置

| 文件 | 内容 | 未配置时 |
| --- | --- | --- |
| `godot-role-policy.json` | `roles` 将本机Agent ID映射为 `review` 或 `artist`；`projectRoots` 为允许的工程绝对路径数组 | 不暴露工具 |
| `godot-upstream.json` | 已审查的Godot MCP启动配置 | 不启动上游 |
| `team-task-policy.json` | 本机组织、项目经理和成员授权 | 不授予管理能力 |
| `secretary-read-scope.json` | `files`、`directories` 只读白名单 | 读取桥拒绝启动 |
| `bilibili-reader-policy.json` | `agentIds` 允许采集的本机角色数组 | 不暴露采集工具 |
| `quota-probe.local.json` | 本机CLI与账号存储位置，供可选额度读取器使用 | 显示无法读取，不冒充余额为零 |

这些文件属于实例，不打包示例用户的ID、账号或授权路径。策略本身不替代宿主运行身份校验。Godot和B站操作继续受原有工具白名单、工程范围及网络边界约束。

## 插件维护

仅修改 `plugin-sources` 源码并运行各自构建/验证脚本。`plugins` 是现有本机安装的生成副本，不入库；不能拿它当第二份源码。讨论组部署仍须使用带验证指纹的部署器，不能跳过验证覆盖运行文件。数据库与浏览器专项夹具需要本机测试环境，不能把它们视作新实例安装步骤。

## 第三方代码

`third-party/dsh-bili-whale` 作为固定版本源码纳入软件，保留 LICENSE、NOTICE 和来源清单，不携带上游 `.git` 或本机账号。仅使用受限读取入口，不自动启用该项目的后台行为或对外发送。
