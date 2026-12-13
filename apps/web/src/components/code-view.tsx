import { useEffect, useState } from "react";
import { useTheme } from "@/components/theme-provider";
import { highlight } from "@/lib/highlight";

/** Shiki-highlighted code with line numbers and #L anchors. Plain text until the grammar loads. */
export function CodeView({ code, language }: { code: string; language: string }) {
  const { resolvedTheme } = useTheme();
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    highlight(code, language, resolvedTheme)
      .then((h) => live && setHtml(h))
      .catch(() => live && setHtml(null));
    return () => {
      live = false;
    };
  }, [code, language, resolvedTheme]);

  // Scroll to and mark #L12 once the lines exist.
  useEffect(() => {
    if (!html) return;
    const mark = () => {
      for (const el of document.querySelectorAll(".code-view .line.is-target")) {
        el.classList.remove("is-target");
      }
      const target =
        location.hash.match(/^#L\d+$/) && document.getElementById(location.hash.slice(1));
      if (target) {
        target.classList.add("is-target");
        target.scrollIntoView({ block: "center" });
      }
    };
    mark();
    window.addEventListener("hashchange", mark);
    return () => window.removeEventListener("hashchange", mark);
  }, [html]);

  if (!html) {
    return (
      <pre className="code-view">
        <code>{code}</code>
      </pre>
    );
  }
  // biome-ignore lint/security/noDangerouslySetInnerHtml: Shiki output, content is escaped
  return <div className="code-view" dangerouslySetInnerHTML={{ __html: html }} />;
}
