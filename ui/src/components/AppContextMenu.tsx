import { useEffect, useRef, useState, type ReactElement } from "react";
import { ContextMenu } from "radix-ui";
import { Copy, ExternalLink, MessageSquareQuote, ArrowUpRight, MessageSquare, ListTodo, Ellipsis, type LucideIcon } from "lucide-react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useOptionalToastActions } from "@/context/ToastContext";
import { useFlyoutAppearance } from "./ui/flyout-appearance";

export type ContextAction = { label: string; onSelect: () => void; disabled?: boolean; destructive?: boolean; icon?: LucideIcon };
export function contextLinkInfo(href: string) {
  const match = href.match(/^(.*?)\/(agents|issues|projects|chats|boardroom)\/([^/?#]+)(?:[/?#]|$)/);
  if (!match || ["new", "all", "recent", "me"].includes(match[3])) return null;
  const [, base, kind, id] = match;
  const label = ({ agents: "查看 Agent", issues: "打开任务", projects: "打开项目", chats: "打开私聊", boardroom: "打开讨论组" } as Record<string, string>)[kind];
  return { base, kind, id, label };
}
/** Preserve editing, body links and selected text; decorative entity avatars belong to their row. */
export function wantsNativeContextMenu(target: EventTarget | null, root: Element, shiftKey = false, entity = false) {
  if (shiftKey || !(target instanceof Element)) return true;
  const selection = window.getSelection();
  if (selection?.toString() && Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i)).some(range => range.intersectsNode(root))) return true;
  if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], video, audio, pre, code, [data-native-context-menu]')) return true;
  if (!entity && target.closest("img")) return true;
  const control = target.closest('a, button, summary, [role="button"], [role="menuitem"]');
  return !!control && control !== root;
}
/** Layout-free enhancement. Feature-owned callbacks retain their permissions and confirmation flows. */
export function AppContextMenu({ children, href, text, actions = [], disabled = false, onNavigate }: {
  children: ReactElement; href?: string; text?: string; actions?: ContextAction[]; disabled?: boolean; onNavigate?: (href: string) => void;
}) {
  const trigger = useRef<HTMLSpanElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  const restoreFocus = useRef(true);
  const priorFocus = useRef<HTMLElement | null>(null);
  const pointer = useRef("mouse");
  const [open, setOpen] = useState(false);
  const toast = useOptionalToastActions();
  const appearance = useFlyoutAppearance();
  const info = href ? contextLinkInfo(href) : null;
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.type === "scroll" && event.target instanceof Node && content.current?.contains(event.target)) return;
      restoreFocus.current = false;
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); window.removeEventListener("blur", close); };
  }, [open]);
  const copy = (value: string, label = "已复制") => { void copyTextToClipboard(value).then(() => {
    toast?.pushToast({ title: label, tone: "success" });
  }).catch(() => toast?.pushToast({ title: "复制失败，请选中文字后复制", tone: "error" })); };
  const related: ContextAction[] = [];
  if (info && onNavigate) {
    if (info.kind === "agents") related.push({ label: "打开私聊", icon: MessageSquare, onSelect: () => onNavigate(`${info.base}/chats/${info.id}`) });
    if (info.kind === "projects" && !href?.includes(`/projects/${info.id}/issues`)) related.push({ label: "查看项目任务", icon: ListTodo, onSelect: () => onNavigate(`${info.base}/projects/${info.id}/issues`) });
  }
  const primary = [...related, ...actions.filter(a => !a.destructive)];
  const dangerous = actions.filter(a => a.destructive);
  const itemClass = "relative flex min-h-9 cursor-default select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-normal outline-hidden focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
  const renderAction = (action: ContextAction) => { const Icon = action.icon ?? Ellipsis; return <ContextMenu.Item key={action.label} disabled={action.disabled} onSelect={action.onSelect} style={action.destructive ? { color: "var(--destructive)" } : undefined} data-slot="dropdown-menu-item"
    className={itemClass + (action.destructive ? " text-destructive focus:bg-destructive/10 focus:text-destructive [&_svg]:text-destructive" : "")}><Icon style={action.destructive ? { color: "var(--destructive)" } : undefined} />{action.label}</ContextMenu.Item>; };
  if (disabled || (!href && !text && !actions.length)) return children;
  return <ContextMenu.Root modal={false} open={open} onOpenChange={next => {
    if (next) { if (keyboard.current) priorFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; restoreFocus.current = true; }
    setOpen(next);
  }}>
    <ContextMenu.Trigger asChild ref={trigger}
      onPointerDownCapture={event => { priorFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; pointer.current = event.pointerType; if (event.pointerType === "touch") event.stopPropagation(); }}
      onContextMenuCapture={event => {
        if ((!keyboard.current && pointer.current === "touch") || wantsNativeContextMenu(event.target, event.currentTarget, event.shiftKey, !!href)) event.stopPropagation();
      }}
      onContextMenu={event => { event.stopPropagation(); }}
      onPointerDown={() => { keyboard.current = false; }}
      onKeyDown={event => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        if (wantsNativeContextMenu(event.target, event.currentTarget, false, !!href)) return;
        event.preventDefault(); keyboard.current = true;
        const bounds = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: bounds.left + 12, clientY: bounds.top + 12 }));
      }}>
      {children}
    </ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Content ref={content} aria-label={text ? "消息操作" : "条目操作"} data-slot="app-context-menu" data-flyout-appearance={appearance} collisionPadding={8}
      onInteractOutside={() => { restoreFocus.current = false; }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        const active = document.activeElement;
        if (restoreFocus.current && (active === document.body || !active || content.current?.contains(active))) {
          const destination = keyboard.current ? trigger.current : priorFocus.current;
          if (destination?.isConnected) destination.focus({ preventScroll: true });
        }
        keyboard.current = false;
      }}
      className="z-50 w-56 max-w-[calc(100vw-1rem)] max-h-(--radix-context-menu-content-available-height) overflow-y-auto rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-md">
      <ContextMenu.Group data-flyout-options>
        {text && <><ContextMenu.Item data-slot="dropdown-menu-item" className={itemClass} onSelect={() => copy(text, "已复制消息")}><Copy />复制消息</ContextMenu.Item>
          <ContextMenu.Item data-slot="dropdown-menu-item" className={itemClass} onSelect={() => copy(text.replace(/\r\n?/g, "\n").split("\n").map(line => "> " + line).join("\n"), "已复制引用文本")}><MessageSquareQuote />复制为引用</ContextMenu.Item></>}
        {href && <ContextMenu.Item data-slot="dropdown-menu-item" className={itemClass} onSelect={() => trigger.current?.click()}><ArrowUpRight />{info?.label ?? "打开"}</ContextMenu.Item>}
        {primary.map(renderAction)}
      </ContextMenu.Group>
      {href && <><ContextMenu.Separator className="my-1 h-px bg-border" /><ContextMenu.Group data-flyout-options>
        {info?.kind === "issues" && /^[A-Z][A-Z0-9]*-\d+$/.test(info.id) && <ContextMenu.Item data-slot="dropdown-menu-item" className={itemClass} onSelect={() => copy(info.id, "已复制任务编号")}><Copy />复制任务编号</ContextMenu.Item>}
        <ContextMenu.Item data-slot="dropdown-menu-item" className={itemClass} onSelect={() => copy(new URL(href, window.location.href).href, "已复制链接")}><Copy />复制链接</ContextMenu.Item>
        <ContextMenu.Item data-slot="dropdown-menu-item" className={itemClass} onSelect={() => window.open(href, "_blank", "noopener,noreferrer")}><ExternalLink />在新标签页打开</ContextMenu.Item>
      </ContextMenu.Group></>}
      {dangerous.length > 0 && <><ContextMenu.Separator className="my-1 h-px bg-border" /><ContextMenu.Group data-flyout-options>{dangerous.map(renderAction)}</ContextMenu.Group></>}
    </ContextMenu.Content></ContextMenu.Portal>
  </ContextMenu.Root>;
}
