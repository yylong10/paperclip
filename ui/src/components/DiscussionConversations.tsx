import { DiscussionAvatar } from "./MessageIdentity";
import { AgentChatPin, useAgentChatPins } from "./AgentChatPin";
import { useQuery } from "@tanstack/react-query";
import { Users, Plus, Pin, PinOff } from "lucide-react";
import { api } from "@/api/client";
import { useCompany } from "@/context/CompanyContext";
import { Link, useLocation } from "@/lib/router";
import { usePluginSlots } from "@/plugins/slots";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
type Room = { id: string; title: string; status: string; participantCount?: number };
export function DiscussionConversations({ search = "" }: { search?: string }) {
  const { selectedCompanyId, selectedCompany } = useCompany();
  const { pathname } = useLocation();
  const pins = useAgentChatPins();
  const { slots } = usePluginSlots({ slotTypes: ["page"], companyId: selectedCompanyId });
  const available = slots.some(s => s.pluginKey === "mdaamirg.boardroom");
  const rooms = useQuery({ queryKey: ["message-discussion-rooms", selectedCompanyId],
    queryFn: () => api.get<{ rooms: Room[] }>("/plugins/mdaamirg.boardroom/api/rooms?companyId=" + encodeURIComponent(selectedCompanyId!)),
    enabled: !!selectedCompanyId && available, refetchInterval: 30000 });
  if (!available) return null;
  const base = "/" + selectedCompany?.issuePrefix + "/boardroom";
  const pinKey = (id: string) => `discussion-chat:${selectedCompanyId}:${id}`;
  const visible = (rooms.data?.rooms ?? []).filter(r => r.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).sort((a,b) => Number(pins.keys.has(pinKey(b.id)))-Number(pins.keys.has(pinKey(a.id))));
  return <section aria-label="讨论组会话" className="flex flex-col gap-1">
    <div className="flex items-center justify-between px-2 py-1"><span className="text-xs font-medium text-muted-foreground">讨论组</span>
      <Button asChild variant="ghost" size="icon-xs"><Link to={base + "/new"} aria-label="新建讨论组"><Plus className="size-4" /></Link></Button></div>
    {rooms.isPending && <p role="status" className="px-2 text-xs text-muted-foreground">正在加载讨论组…</p>}
    {rooms.isError && <div className="px-2 text-xs text-destructive">讨论组加载失败 <button onClick={() => void rooms.refetch()} className="underline">重试</button></div>}
    {visible.map(room => <div key={room.id} className="group/agent-pin relative"><Link key={room.id} to={base + "/" + room.id} contextActions={[{ label: pins.keys.has(pinKey(room.id)) ? "取消置顶" : "置顶", icon: pins.keys.has(pinKey(room.id)) ? PinOff : Pin, disabled: !pins.canPin, onSelect: () => pins.toggle(pinKey(room.id)) }]} aria-current={pathname.endsWith("/" + room.id) ? "page" : undefined}
      className={cn("flex min-w-0 items-center gap-3 rounded-md px-2.5 py-3 pr-10 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", pathname.endsWith("/" + room.id) && "bg-accent")}>
      <DiscussionAvatar roomId={room.id}/>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="truncate text-sm font-medium">{room.title}</span><span className="text-xs text-muted-foreground">{room.status === "closed" ? "已结束 · 可查阅" : "多人讨论"}</span></span></Link><button type="button" aria-label={(pins.keys.has(pinKey(room.id))?"取消置顶 ":"置顶 ")+room.title} aria-pressed={pins.keys.has(pinKey(room.id))} disabled={!pins.canPin} onClick={()=>pins.toggle(pinKey(room.id))} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-xs text-muted-foreground opacity-0 hover:bg-accent focus-visible:opacity-100 group-hover/agent-pin:opacity-100 pointer-coarse:opacity-100">{pins.keys.has(pinKey(room.id))?<PinOff className="size-4"/>:<Pin className="size-4"/>}</button></div>)}
    {rooms.isSuccess && !visible.length && <p className="px-2 py-2 text-xs text-muted-foreground">{search ? "没有匹配的讨论组" : "暂无讨论组，点击 ＋ 创建"}</p>}
  </section>;
}
