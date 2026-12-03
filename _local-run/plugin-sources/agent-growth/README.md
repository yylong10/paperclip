# 人格与成长

本机 Paperclip 可选插件；组织配置仅启用用户授权的岗位。软件源在本目录，实例人格与经历存于 Paperclip 插件 company state，不进入项目 Git。`persona_growth` 通过现有本机任务 MCP 桥访问受认证 API；Agent 身份由运行令牌提供，不能通过参数改成他人。

## 入口与数据

Agent 页面 → 人格与成长。支持查看/编辑人格、暂停、锁定原文片段、历史回退、查看待整理经历及重试异常。人格只有插件状态这一份权威源，不另建 persona.md / soul.md 双份维护。历史保留旧人格和来源运行引用；读取时给 Agent 当前人格与最近三次反思，完整历史留页面。

ACP 每轮运行（含续接）通过可选 runtimePromptSources 读取同宿主插件快照；未配置时不请求，配置后失败明确中止本轮，避免使用过时人格。只返回人格、活跃倾向及最多6条、合计2200字的相关认识，不持久化第二份源。read 提供详细信息，search 检索完整反思史与倾向；source 核对运行摘要。该共享加载器不识别人格业务、不支持任意外部 URL，认证和归属仍由宿主插件 API 控制。

observe 可附本任务描述的原文 quote，宿主精确匹配后标记已核对；无原文则标记角色自述。程序绑定运行来源、隔离岗位、限制长度、核对版本与锁定片段；这些不是完备的语义安全判定。岗位/权限/用户偏好继续由宿主配置控制。

## 调度

重要纠正、意外结果、重复模式：来源运行结束后处理；初步兴趣/问题：积累同主题证据，或24小时后合并整理。仅有 pending 才创建原生内部任务，使用 issues.requestWakeup，沿用宿主的运行并发、额度检查和费用归属（billingCode=agent-growth）。不另启服务、守护进程或模型 API。

宿主每15分钟触发一次轻量兜底回调。插件只查看内存中的已登记义务：没有 pending/active 时不查询数据库、不调用模型；宿主自身仍可能记录该调度的运行元数据。启动由公司 configChanged 加载持久状态。未完成任务需核查原生状态；失败可见并停止空转重试，用户可重试。后台整理最短间隔1小时、滚动24小时最多3次；同一活跃任务不重复创建，事件和写入串行化，创建/唤醒均有幂等键。

reflect 保存可检索认识，相同文本归一化去重并合并证据；任务标题与描述仅在插件内用于关键词相关性排序，不发到额外模型。提案关联认识先保持 pending，接受才 active，拒绝则 rejected；supersedes 引用旧认识，复核通过后旧认识标记 superseded。以上失效状态不注入，历史仍可查；语义近似与矛盾仍由模型判断。changes 最多两项，形成待复核提案；另一原生任务会话通过 review 接受或拒绝，提出者不能同次运行自批。接受后新倾向进入 trial；supported 要求不同后续运行的证据，修改内容须重新试用；retired 停止注入。用户修改使旧提案失效，回退同时恢复倾向。复核可紧接整理，但共同受24小时三次上限约束。独立会话并非独立模型，仍会有判断误差。

依据 Hermes 的稳定身份快照和历史检索、Letta 的独立记忆复核、OpenClaw 的身份连续性实践设计；没有引入其他 harness 的运行框架或复制其源码。参考：<https://hermes-agent.nousresearch.com/docs/user-guide/features/personality>、<https://docs.letta.com/configuration/memory>、<https://docs.openclaw.ai/reference/templates/SOUL>。

## 构建与验证

手动整理和异常重试仍遵守现有冷却期及每日预算；不能启动时返回明确原因，重试被拒绝时保留原始异常，避免把未派发显示成成功。对应回归见 `manual-dispatch.test.mjs`。

`node build.mjs` 构建 worker/UI。`node build-tests.mjs` 后运行 `node --test test.mjs runtime.test.mjs review-runtime.test.mjs lessons.test.mjs`。运行时覆盖隔离、原生派发、独立复核、并发新经历、冷却和重载；纯逻辑覆盖试用、后续证据、拒绝、回退、旧记录检索。共享加载器测试位于 adapter-utils 的 runtime-prompt-sources.test.mjs。

安装/修改能力声明须通过 Paperclip 插件管理登记；不能只替换 manifest 文件冒充权限已生效。安装后仅重载本插件。角色指令源见 Shanhai agents/growth.template.md；Codex 工具批准仅限 persona_growth，不更改沙箱。备份或迁移时同时保存插件实例状态、角色配置和原生来源记录；仅复制软件不携带人格与成长史。

回退同步恢复人格、倾向和认识状态；历史仍可追溯。暂定认识在快照中明确标注未独立复核。页面支持停止/恢复单条认识的自动引用，适用于验收记录，不删除历史。更新倾向的验证方式须重新试用；恢复旧倾向也计入八条活跃上限。新增回归：node --test review-fixes.test.mjs。

回归新增 carbon-fixes.test.mjs、public-runtime.test.mjs：复核回退不能留下孤立pending认识，锁定操作检查版本，公开B站回复运行仅取基础人格，不读取私人成长认识。
