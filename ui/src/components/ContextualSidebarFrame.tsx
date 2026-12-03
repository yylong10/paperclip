import { contextualParent, PAGE_SECTIONS } from "@/lib/page-navigation";
import { uiText as __uiText } from "@/i18n/ui-text";
import { ChevronLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useCompany } from "@/context/CompanyContext";
import { useSidebar } from "@/context/SidebarContext";
import { useNavigate, useLocation } from "@/lib/router";
import {
  type ContextualSidebarSurface,
} from "@/lib/shell-navigation";
import { cn } from "@/lib/utils";

export function ContextualSidebarFrame({
  surface,
  title,
  icon: Icon,
  fallbackTo = "/dashboard",
  showHeader = true,
  className,
  children,
}: {
  surface: ContextualSidebarSurface;
  title: string;
  icon?: LucideIcon;
  fallbackTo?: string;
  showHeader?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { selectedCompany } = useCompany();
  const { isMobile, setSidebarOpen } = useSidebar();

  const { pathname } = useLocation();
  const proposedParent = contextualParent(surface, fallbackTo);
  const relativePath = "/" + pathname.split("/").filter(Boolean).slice(1).join("/");
  const parent = relativePath === proposedParent.href ? PAGE_SECTIONS.overview : proposedParent;
  function goBack() {
    navigate(parent.href);
    if (isMobile) setSidebarOpen(false);
  }

  return (
    <aside
      data-contextual-sidebar={surface}
      className={cn("flex h-full min-h-0 w-full flex-col bg-muted", className)}
    >
      {showHeader ? (
        <div className="flex shrink-0 flex-col gap-1 px-3 py-3">
          <button
            type="button"
            onClick={goBack}
            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`返回${parent.label}`}
          >
            <ChevronLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{`返回${parent.label}`}</span>
          </button>
          <div className="flex min-w-0 items-center gap-2 px-2 py-1">
            {Icon ? <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
            <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">{title}</span>
          </div>
        </div>
      ) : null}
      {children}
    </aside>
  );
}
