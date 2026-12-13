import type { HighlighterCore } from "shiki/core";

/**
 * Shiki, loaded on demand: the core, the engine, two themes and only the
 * grammars a paste actually asks for. Nothing here ships in the main bundle.
 */
const THEMES = { light: "github-light", dark: "github-dark" } as const;

let highlighter: Promise<HighlighterCore> | null = null;

function getHighlighter() {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, light, dark] =
      await Promise.all([
        import("shiki/core"),
        import("shiki/engine/javascript"),
        import("shiki/themes/github-light.mjs"),
        import("shiki/themes/github-dark.mjs"),
      ]);
    return createHighlighterCore({
      themes: [light.default, dark.default],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  })();
  return highlighter;
}

async function loadLanguage(h: HighlighterCore, lang: string) {
  if (lang === "plaintext" || h.getLoadedLanguages().includes(lang)) return true;
  const { bundledLanguages } = await import("shiki/langs");
  const loader = bundledLanguages[lang as keyof typeof bundledLanguages];
  if (!loader) return false;
  await h.loadLanguage(loader);
  return true;
}

/**
 * Highlighted HTML with one `<span class="line" id="L{n}">` per line, each
 * starting with a `#L{n}` link. Shiki escapes the content, so the result is
 * safe to set as innerHTML.
 */
export async function highlight(code: string, lang: string, theme: "light" | "dark") {
  const h = await getHighlighter();
  const known = await loadLanguage(h, lang);
  return h.codeToHtml(code, {
    lang: known ? lang : "plaintext",
    theme: THEMES[theme],
    transformers: [
      {
        // Keep the theme's text colour but let our --code-surface show through.
        pre(node) {
          const style = String(node.properties.style ?? "");
          node.properties.style = style.replace(/background-color:[^;]+;?/, "");
        },
        line(node, line) {
          node.properties.id = `L${line}`;
          node.children.unshift({
            type: "element",
            tagName: "a",
            properties: {
              href: `#L${line}`,
              className: ["line-no"],
              "aria-hidden": "true",
              tabindex: "-1",
            },
            children: [{ type: "text", value: String(line) }],
          });
        },
      },
    ],
  });
}
