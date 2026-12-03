# 讨论组本地源码

基于 `paperclip-plugin-boardroom` 0.1.1，保留 MIT 许可。这里是讨论组扩展的唯一维护入口，安装目录中的 `dist` 是构建产物。

## 常用命令

在此目录运行：

```powershell
node build.mjs
node scripts/typecheck.mjs
node scripts/verify.mjs
node scripts/deploy.mjs
```

`verify` 依次完成全源码严格类型检查、架构防回退检查、构建、单元检查、事务回滚的真实 PostgreSQL 集成检查、宿主 SQL 校验和浏览器回归；失败即停止。浏览器测试拦截写操作，不调用模型。当前浏览器夹具使用本机保留的安装验收讨论组，换机需要先准备对应夹具。

`deploy` 只接受与当前源码指纹一致的通过记录；发现活跃讨论时拒绝部署。部署先停用插件、备份源码/产物和数据库，再替换并检查接口；失败回滚。它不会重启整个 Paperclip 服务。运行中的页面需刷新以加载新 UI。

## 路径配置

正常安装位置自动定位 Paperclip 主目录，不写死盘符或依赖版本目录。临时目录构建时设置 `PAPERCLIP_ROOT`。另可设置：

| 环境变量 | 用途 |
| --- | --- |
| `PAPERCLIP_DATA_ROOT` | 本机数据目录；默认主目录的同级 `paperclip-data` |
| `PAPERCLIP_URL` | 本机服务地址；默认 `http://127.0.0.1:3100` |
| `BOARDROOM_BROWSER` | 浏览器可执行路径；默认已安装的 Edge |
| `PAPERCLIP_TEST_DATABASE_URL` | 本机测试及部署备份的数据库连接 |

依赖从已安装的 Paperclip 工作区解析，不另装一套 Node 依赖。认证从本机数据目录读取，不在脚本中保存或输出令牌。

## 代码入口

- `src/ui/index.tsx`：页面及路由；`components/`、`regions/`：完整类型化的独立界面模块。
- `src/ui/regions/*-panel.tsx`：记忆、运行控制和工作流；`quote-state.tsx`：引用草稿。
- `src/ui/styles.css`：讨论组样式；不编辑构建后的 JS/CSS。
- `src/api/`：权限校验、请求解析和响应；`src/db/`：数据库映射与查询。
- `src/engine/`：调度、运行恢复、交接、记忆、纠偏及工作流。
- `migrations/`：完整的 001–006 迁移；已应用的迁移不改写。
- `scripts/`：构建工具解析、检查、部署和源码指纹。

设计边界和维护约束见 [ARCHITECTURE.md](ARCHITECTURE.md)。旧字符串补丁和旧编译基线仅保留在部署备份中，不再参与构建。
