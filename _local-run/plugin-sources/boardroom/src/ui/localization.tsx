// Maintained UI source. Build directly; do not patch compiled output.
const boardroomRoleZh = (value: string) =>
  (
    ({
      general: "通用",
      engineer: "工程师",
      researcher: "研究员",
      cto: "技术负责人",
      pm: "项目经理",
      designer: "设计师",
      ceo: "首席执行官",
      cmo: "市场负责人",
      cfo: "财务负责人",
      qa: "质量保证",
    }) as Record<string, string>
  )[value] ?? value;
const BOARDROOM_ERROR_ZH: Record<string, string> = {
  agent_not_allowed: "Agent 不可直接使用讨论室管理接口。",
  not_a_company_member: "当前用户不是本组织的有效成员。",
  role_cannot_post: "当前角色只有阅读权限。",
  control_requires_owner_or_admin: "只有主持人或组织管理员可以执行此操作。",
  too_many_participants: "讨论成员超过人数上限。",
  participants_required: "请至少选择一个 Agent。",
  duplicate_participant: "同一个 Agent 不能重复加入。",
  turn_cap_out_of_range: "发言次数上限超出允许范围。",
  agent_not_in_company: "所选 Agent 不属于当前组织。",
  room_not_found: "讨论室不存在或无权访问。",
  room_closed: "讨论室已关闭，无法发送消息或修改设置。",
  round_not_allowed: "只有主持人或组织管理员可以开始讨论轮次。",
  round_active: "当前已有进行中的轮次，请等待结束或先停止。",
  turn_cap_reached: "发言次数已达上限，请先提高上限。",
  idempotency_key_in_use: "此消息标识已被使用，请刷新后重试。",
  project_not_in_company: "所选项目不属于当前组织。",
  issue_not_in_company: "所选任务不属于当前组织。",
  user_not_in_company: "所选执行者不是本组织的有效成员。",
  round_not_found: "未找到该讨论轮次。",
};
export { boardroomRoleZh, BOARDROOM_ERROR_ZH };
