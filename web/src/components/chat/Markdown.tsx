import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { CopyButton } from "./CopyButton";

/** The plain text inside a rendered node - what the copy button puts on the clipboard. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

const COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-5 mb-2 flex items-center gap-2 font-display text-lg font-semibold text-white first-letter:uppercase first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-5 mb-2 flex items-center gap-2 font-display text-base font-semibold text-white first-letter:uppercase first:mt-0">
      <span className="h-3.5 w-1 bg-ultron-500" aria-hidden />
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-1.5 font-display text-sm font-semibold text-ink-200 first-letter:uppercase first:mt-0">
      {children}
    </h3>
  ),
  p: ({ children }) => <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  em: ({ children }) => <em className="text-ink-300">{children}</em>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-ultron-300 underline decoration-ultron-700 underline-offset-2 hover:text-ultron-400">
      {children}
    </a>
  ),
  // Unordered items get a red diamond; ordered ones keep their numbers.
  ul: ({ children }) => (
    <ul className="my-2 space-y-1 pl-4 [&>li]:relative [&>li]:before:absolute [&>li]:before:top-[0.6em] [&>li]:before:-left-3.5 [&>li]:before:size-1.5 [&>li]:before:rotate-45 [&>li]:before:bg-ultron-500/80 [&>li]:before:content-['']">
      {children}
    </ul>
  ),
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 marker:font-mono marker:text-xs marker:text-ultron-400">{children}</ol>,
  li: ({ children }) => <li className="pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-white/20 px-4 py-1.5 text-ink-300">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-0 border-t border-dashed border-ink-800" />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-2xl bg-ink-900">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-ultron-500/10">{children}</thead>,
  th: ({ children }) => (
    <th className="border-b border-white/6 px-4 py-1.5 text-left font-display font-semibold text-white first-letter:uppercase">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="border-b border-white/6 px-3 py-1.5 align-top font-mono text-[11px] text-ink-300">{children}</td>,
  pre: ({ children }) => {
    const code = Children.toArray(children)[0];
    const className = isValidElement<{ className?: string }>(code) ? (code.props.className ?? "") : "";
    const language = /language-(\S+)/.exec(className)?.[1] ?? "text";
    return (
      <div className="my-3 overflow-hidden rounded-2xl bg-ink-900">
        <div data-chrome className="flex items-center justify-between border-b border-white/6 px-4 py-1">
          <span className="flex items-center gap-1.5 text-[10px] text-ink-500 first-letter:uppercase">
            {language}
          </span>
          <CopyButton text={textOf(children).replace(/\n$/, "")} />
        </div>
        <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-ink-300">{children}</pre>
      </div>
    );
  },
  code: ({ children, className }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded-md bg-white/8 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-200">{children}</code>
    ),
};

/** Assistant text, rendered: GitHub-flavoured markdown with highlighted code. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="text-base text-ink-200 [overflow-wrap:anywhere]">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: false }]]} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
