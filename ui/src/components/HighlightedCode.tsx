import { useEffect, useState, type ReactNode } from "react";
import { classHighlighter, highlightTree } from "@lezer/highlight";
/** Lazy-load grammars. Unknown/large code remains readable and copyable verbatim. */
export function HighlightedCode({ language, text }: { language: string; text: string }) {
  const [result, setResult] = useState<{ text: string; language: string; nodes: ReactNode[] }>();
  useEffect(() => {
    let active = true;
    if (!language || text.length > 100_000) return;
    import("@codemirror/language-data").then(async ({ languages }) => {
      const grammar = languages.find(entry => entry.name.toLowerCase() === language.toLowerCase() || entry.alias.includes(language.toLowerCase()));
      if (!grammar) return;
      const support = await grammar.load();
      const nodes: ReactNode[] = []; let cursor = 0;
      highlightTree(support.language.parser.parse(text), classHighlighter, (from, to, classes) => {
        if (from > cursor) nodes.push(text.slice(cursor, from));
        nodes.push(<span key={from} className={classes}>{text.slice(from, to)}</span>); cursor = to;
      });
      nodes.push(text.slice(cursor));
      if (active) setResult({ text, language, nodes });
    }).catch(() => { /* Preserve source when a grammar cannot load. */ });
    return () => { active = false; };
  }, [language, text]);
  return <code className={language ? `language-${language}` : undefined}>{result?.text === text && result.language === language ? result.nodes : text}</code>;
}
