import { uiText as __uiText } from "@/i18n/ui-text";
import { useEffect } from "react";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { NewAgentSetup } from "../components/new-agent/NewAgentSetup";

export function NewAgent() {
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => {
    setBreadcrumbs([
      { label: __uiText("Agents"), href: "/agents" },
      { label: __uiText("New agent") },
    ]);
  }, [setBreadcrumbs]);
  return <NewAgentSetup />;
}
