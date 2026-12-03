import { RailToggle } from "./CollapsibleRail";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, CircleCheck, Inbox, Network, LayoutDashboard, Folder, Boxes, Unplug, History, Settings, SquarePen, Users } from "lucide-react";
import { Link, useLocation } from "@/lib/router";
import { useDialogActions } from "@/context/DialogContext";
import { useAgentChatNavigation } from "@/hooks/useAgentChatNavigation";
import { useCompany } from "@/context/CompanyContext";
import { api } from "@/api/client";
import { usePluginSlots } from "@/plugins/slots";
import { AgentAvatar } from "./AgentAvatar";
import { DiscussionAvatar } from "./MessageIdentity";
import { agentRouteRef, cn } from "@/lib/utils";
import { SidebarAccountMenu } from "./SidebarAccountMenu";
const linkClass="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export function AvatarConversationRail(){
 const {companyId,agents}=useAgentChatNavigation();const {selectedCompany}=useCompany();const {pathname}=useLocation();
 const {slots}=usePluginSlots({slotTypes:["page"],companyId});const available=slots.some(s=>s.pluginKey==="mdaamirg.boardroom");
 const rooms=useQuery({queryKey:["message-discussion-rooms",companyId],queryFn:()=>api.get<{rooms:{id:string;title:string}[]}>("/plugins/mdaamirg.boardroom/api/rooms?companyId="+encodeURIComponent(companyId!)),enabled:!!companyId&&available,refetchInterval:30000});
 const base="/"+selectedCompany?.issuePrefix+"/boardroom";
 return <nav aria-label="会话头像" className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto py-2">
 <RailToggle />
 {available&&<Link to={base+"/new"} title="新建讨论组" aria-label="新建讨论组" className={linkClass}><Users className="size-5"/></Link>}
 {(rooms.data?.rooms??[]).map(r=><Link key={r.id} to={base+"/"+r.id} title={r.title+" · 讨论组"} aria-label={r.title+" · 讨论组"} aria-current={pathname.endsWith("/"+r.id)?"page":undefined} className={cn(linkClass,pathname.endsWith("/"+r.id)&&"bg-accent ring-1 ring-ring")}><DiscussionAvatar roomId={r.id}/></Link>)}
 {agents.isPending&&<span role="status" className="text-xs">加载中</span>}
 {(agents.data??[]).filter(a=>a.status!=="terminated"&&a.status!=="pending_approval").map(a=><Link key={a.id} to={"/chats/"+encodeURIComponent(agentRouteRef(a))} title={a.name+(a.title?" · "+a.title:"")} aria-label={a.name+" · 私聊"} aria-current={pathname.endsWith("/"+a.id)||pathname.endsWith("/"+agentRouteRef(a))?"page":undefined} className={cn(linkClass,(pathname.endsWith("/"+a.id)||pathname.endsWith("/"+agentRouteRef(a)))&&"bg-accent ring-1 ring-ring")}><AgentAvatar agent={a} size={40}/></Link>)}
 </nav>;
}
