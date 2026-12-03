import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "./ui/button";
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const RailContext=createContext<{collapsed:boolean;toggle:()=>void;name:string}|null>(null);
export function RailToggle(){const rail=useContext(RailContext);if(!rail)return null;return <Button variant="ghost" size="icon-sm" className="shrink-0" title={(rail.collapsed?"展开":"折叠")+rail.name} aria-label={(rail.collapsed?"展开":"折叠")+rail.name} aria-expanded={!rail.collapsed} onClick={rail.toggle}>{rail.collapsed?<ChevronsRight className="size-4"/>:<ChevronsLeft className="size-4"/>}</Button>;}
export function CollapsibleRail({name,storageKey,defaultWidth,minWidth=208,maxWidth=420,children,collapsedContent,singleContent=false}:{name:string;storageKey:string;defaultWidth:number;minWidth?:number;maxWidth?:number;children:ReactNode;collapsedContent?:ReactNode;singleContent?:boolean}) {
 const [state,setState]=useState(()=>{try{const s=JSON.parse(localStorage.getItem(storageKey)??"null");return {width:clamp(Number.isFinite(s?.width)?s.width:defaultWidth,minWidth,maxWidth),collapsed:s?.collapsed===true};}catch{return {width:defaultWidth,collapsed:false};}});
 const shell=useRef<HTMLElement>(null),handle=useRef<HTMLDivElement>(null);
 const stateRef=useRef(state);stateRef.current=state;
 const cleanup=useRef<()=>void>(()=>{});
 useEffect(()=>()=>cleanup.current(),[]);
 const save=(next:typeof state)=>{stateRef.current=next;setState(next);try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{}};
 const maxAvailable=()=>Math.max(minWidth,Math.min(maxWidth,window.innerWidth-280-Array.from(document.querySelectorAll<HTMLElement>("[data-collapsible-rail]")).filter(e=>e!==shell.current).reduce((sum,e)=>sum+e.getBoundingClientRect().width,0)));
 const width=state.collapsed?64:state.width;
 const toggle=()=>save({...stateRef.current,collapsed:!stateRef.current.collapsed});
 return <RailContext.Provider value={{name,collapsed:state.collapsed,toggle}}><aside ref={shell} className="collapsible-rail relative flex h-full min-h-0 shrink-0 flex-col border-r border-border bg-background" style={{width}} data-collapsible-rail={name} data-collapsed={state.collapsed}>
  <div className="relative min-h-0 flex-1 overflow-hidden">
   <div className="rail-detail absolute inset-y-0 left-0 flex min-h-0 flex-col" style={{width:singleContent?width:state.width}} aria-hidden={!singleContent&&state.collapsed} inert={!singleContent&&state.collapsed}>{children}</div>
   {!singleContent&&<div className="rail-icons absolute inset-y-0 left-0 flex min-h-0 flex-col" style={{width:64}} aria-hidden={!state.collapsed} inert={!state.collapsed}>{collapsedContent}</div>}
  </div>
  <div ref={handle} role="separator" aria-label={"调整"+name+"宽度"} aria-orientation="vertical" aria-valuemin={64} aria-valuemax={maxWidth} aria-valuenow={width} tabIndex={0}
   className="pane-resize-handle absolute inset-y-0 z-20 cursor-col-resize touch-none focus-visible:bg-ring hover:bg-ring/30" style={{right:-4,width:8}}
   onPointerDown={e=>{
    e.preventDefault();e.stopPropagation();cleanup.current();
    const el=shell.current!;const startX=e.clientX,startWidth=el.getBoundingClientRect().width,max=maxAvailable();
    let previewCollapsed=stateRef.current.collapsed;let raw=startWidth,painted=startWidth,frame=0;
    const detail=el.querySelector<HTMLElement>(".rail-detail"),icons=el.querySelector<HTMLElement>(".rail-icons");
    const collapseBelow=minWidth-80,expandAbove=minWidth-48;
    const ctl=new AbortController();const oldSelect=document.body.style.userSelect,oldCursor=document.body.style.cursor;
    document.body.style.userSelect="none";document.body.style.cursor="col-resize";el.dataset.resizing="true";
    // Read geometry once. Drag frames update only DOM width; React commits at release.
    const paint=()=>{frame=0;painted=clamp(raw,64,max);el.style.width=painted+"px";const nextCollapsed=previewCollapsed ? painted<expandAbove : painted<collapseBelow;if(nextCollapsed!==previewCollapsed){previewCollapsed=nextCollapsed;el.dataset.collapsed=String(previewCollapsed);if(detail&&!singleContent){detail.inert=previewCollapsed;detail.setAttribute("aria-hidden",String(previewCollapsed));}if(icons){icons.inert=!previewCollapsed;icons.setAttribute("aria-hidden",String(!previewCollapsed));}}if(detail&&(singleContent||!previewCollapsed))detail.style.width=painted+"px";handle.current?.setAttribute("aria-valuenow",String(Math.round(painted)));};
    window.addEventListener("pointermove",ev=>{ev.preventDefault();raw=startWidth+ev.clientX-startX;if(!frame)frame=requestAnimationFrame(paint);},{signal:ctl.signal,passive:false});
    const release=()=>{if(frame)cancelAnimationFrame(frame);ctl.abort();document.body.style.userSelect=oldSelect;document.body.style.cursor=oldCursor;delete el.dataset.resizing;cleanup.current=()=>{};};
    const stop=()=>{paint();release();const collapsed=previewCollapsed;save({width:collapsed?stateRef.current.width:clamp(raw,minWidth,max),collapsed});};
    cleanup.current=release;
    window.addEventListener("pointerup",stop,{signal:ctl.signal,once:true});window.addEventListener("pointercancel",stop,{signal:ctl.signal,once:true});window.addEventListener("blur",stop,{signal:ctl.signal,once:true});
   }}
   onDoubleClick={()=>save({width:defaultWidth,collapsed:false})}
   onKeyDown={e=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();if(e.key==="Home")save({...stateRef.current,collapsed:true});else if(e.key==="End")save({width:maxAvailable(),collapsed:false});else if(stateRef.current.collapsed&&e.key==="ArrowRight")save({...stateRef.current,collapsed:false});else save({width:clamp(width+(e.key==="ArrowLeft"?-16:16),minWidth,maxAvailable()),collapsed:false});}} />
 </aside></RailContext.Provider>;
}
