import { Link } from "@/lib/router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Users } from "lucide-react";
import { api } from "@/api/client";
import { agentsApi } from "@/api/agents";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { AgentAvatar, type AvatarAgent } from "./AgentAvatar";
export function useDiscussionIdentity(roomId?: string) {
 const { selectedCompanyId } = useCompany();
 return useQuery({ queryKey:["message-discussion-identity",selectedCompanyId,roomId],
 queryFn:()=>api.get<{room:{title:string};participants:{agentId:string;name:string}[]}>("/plugins/mdaamirg.boardroom/api/rooms/"+encodeURIComponent(roomId!)+"?companyId="+encodeURIComponent(selectedCompanyId!)),
 enabled:!!selectedCompanyId && !!roomId, staleTime:60000 });
}
export function DiscussionAvatar({roomId}:{roomId:string}) {
 const {selectedCompanyId}=useCompany();
 const detail=useDiscussionIdentity(roomId);
 const agents=useQuery({queryKey:queryKeys.agents.list(selectedCompanyId!),queryFn:()=>agentsApi.list(selectedCompanyId!),enabled:!!selectedCompanyId});
 const members=detail.data?.participants??[];
 const shown=members.slice(0,members.length>4?3:4);
 return <span role="img" aria-label={members.length ? "讨论组成员："+members.map(m=>m.name).join("、") : "讨论组头像"}
 className="grid size-10 shrink-0 grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-lg bg-muted p-0.5">
 {shown.length ? shown.map(m=><span key={m.agentId} className="flex items-center justify-center overflow-hidden"><AgentAvatar agent={agents.data?.find(a=>a.id===m.agentId)??{id:m.agentId,name:m.name}} size={20}/></span>) : <Users className="col-span-2 row-span-2 size-5 place-self-center text-muted-foreground"/>}
 {members.length>4 && <span className="flex items-center justify-center text-xs text-muted-foreground">+{members.length-3}</span>}
 </span>;
}
export function MessageIdentity({agent,roomId}:{agent?:AvatarAgent & {title?:string|null};roomId?:string}) {
 const room=useDiscussionIdentity(roomId);
 const title=agent?.name??room.data?.room.title??"讨论组";
 return <header className="flex shrink-0 min-w-0 items-center gap-3 border-b border-border py-3" aria-label="当前会话">
 <Link to="/chats" aria-label="返回全部会话" title="全部会话" className="flex size-9 shrink-0 items-center justify-center rounded-md hover:bg-accent"><ArrowLeft className="size-5" /></Link>
 {roomId?<DiscussionAvatar roomId={roomId}/>:<AgentAvatar agent={agent} size={40}/>}
 <span className="flex min-w-0 flex-col gap-0.5"><h1 className="truncate text-base font-semibold">{title}</h1><span className="text-xs text-muted-foreground">{roomId ? "讨论组 · "+(room.data?.participants.length??"…")+" 位成员" : agent?.title === title ? "私聊" : agent?.title??"私聊"}</span></span>
 </header>;
}
