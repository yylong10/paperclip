import { Fragment, type ReactNode } from "react";
import { uiText } from "./ui-text";

/** Reorder reviewed sentences while preserving escaped values and code markup. */
export function UiMessage({ source, values }: { source: string; values: Readonly<Record<string, ReactNode>> }) {
  const parts = uiText(source).split(/(\{[A-Za-z][A-Za-z0-9_]*\})/g);
  return <>{parts.map((part, index) => {
    const key = /^\{([A-Za-z][A-Za-z0-9_]*)\}$/.exec(part)?.[1];
    return <Fragment key={index}>{key && Object.hasOwn(values, key) ? values[key] : part}</Fragment>;
  })}</>;
}
