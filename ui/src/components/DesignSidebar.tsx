import { uiText as __uiText } from "@/i18n/ui-text";
import type { Issue } from "@paperclipai/shared";
import { WandSparkles, ListTodo, CirclePlus, FolderOpen, ClipboardList, LayoutDashboard, MessagesSquare, PackageCheck, CalendarClock, Search, Puzzle, Bot } from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { SidebarAccountMenu } from "./SidebarAccountMenu";
import { SidebarCompanyMenu } from "./SidebarCompanyMenu";
import { SidebarNavItem } from "./SidebarNavItem";
import { SidebarSection } from "./SidebarSection";
import { RecentTaskNavItem, recentTaskPathRef } from "./RecentTaskNavItem";
import { TruncatedTextMarqueeProvider } from "./TruncatedText";
import { Button } from "./ui/button";
import { FlyoutAppearanceProvider } from "./ui/flyout";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { useScrollbarWhileScrolling } from "./side-panel/use-scrollbar-while-scrolling";

export type DesignSidebarRecentTask = Pick<Issue, "id" | "companyId" | "identifier" | "title">;

/** Shared staged sidebar. The caller supplies company-scoped recent tasks and actions. */
export function DesignSidebar({ onNewTask, recentTasks = [] }: { onNewTask: () => void; recentTasks?: readonly DesignSidebarRecentTask[] }) {
  const { selectedCompany } = useCompany();
  const root = `/${selectedCompany?.issuePrefix ?? "PAP"}`;
  const companyRecentTasks = recentTasks.filter(task => task.companyId === selectedCompany?.id);
  const handleRecentScroll = useScrollbarWhileScrolling();
  return (
    <FlyoutAppearanceProvider><TruncatedTextMarqueeProvider>
      <div className="design-sidebar">
        <div className="design-sidebar-brand">
          <SidebarCompanyMenu showChevron={false} />
          <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="design-sidebar-search" aria-label={__uiText("Global search")} onClick={() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true }))}><Search aria-hidden /></Button></TooltipTrigger><TooltipContent side="right">{__uiText("Search tasks, agents, projects")}</TooltipContent></Tooltip>
        </div>
        <nav className="design-sidebar-navigation" aria-label="Main navigation">
          <div className="design-sidebar-primary">
            <Button variant="ghost" className="design-sidebar-new-task" onClick={onNewTask}><CirclePlus aria-hidden />{__uiText("New Task")}</Button>
            <SidebarNavItem className="design-sidebar-item" to={`${root}/dashboard`} label={__uiText("Dashboard")} icon={LayoutDashboard} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/chats`} label={__uiText("Chat")} icon={MessagesSquare} />
          </div>
          <SidebarSection label={__uiText("Work")}>
            <SidebarNavItem className="design-sidebar-item" to={`${root}/issues`} label={__uiText("Tasks")} icon={ListTodo} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/projects`} label={__uiText("Projects")} icon={FolderOpen} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/routines`} label={__uiText("Routines")} icon={CalendarClock} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/artifacts`} label={__uiText("Artifacts")} icon={PackageCheck} />
          </SidebarSection>
          <SidebarSection label={__uiText("Org")}>
            <SidebarNavItem className="design-sidebar-item" to={`${root}/agents`} label={__uiText("Agents")} icon={Bot} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/skills`} label={__uiText("Skills")} icon={WandSparkles} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/apps`} label={__uiText("Plugins")} icon={Puzzle} />
            <SidebarNavItem className="design-sidebar-item" to={`${root}/activity`} label={__uiText("Audit")} icon={ClipboardList} />
          </SidebarSection>
          {companyRecentTasks.length > 0 ? <div className="design-sidebar-recents">
            <SidebarSection label={__uiText("Recent Tasks")}>
              <div onScroll={handleRecentScroll} className="design-sidebar-recent-list scrollbar-while-scrolling" role="region" aria-label={__uiText("Recent tasks")} tabIndex={0}>
              {companyRecentTasks.map(issue => <RecentTaskNavItem key={issue.id} task={issue} className="design-sidebar-item" to={`${root}/issues/${recentTaskPathRef(issue)}`} label={issue.title} />)}
              </div>
            </SidebarSection>
          </div> : null}
        </nav>
        <div className="design-sidebar-account"><SidebarAccountMenu /></div>
      </div>
    </TruncatedTextMarqueeProvider></FlyoutAppearanceProvider>
  );
}
