import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'

// Tailwind-styled element mappings for the subset of markdown model output uses.
// Headings are demoted (an h1 from a model shouldn't outrank the page title).
const components: Components = {
  h1: ({ children }) => (
    <h3 className="mt-4 mb-1.5 font-display text-[15px] text-ink">{children}</h3>
  ),
  h2: ({ children }) => (
    <h4 className="mt-4 mb-1.5 font-display text-[14px] text-ink">{children}</h4>
  ),
  h3: ({ children }) => (
    <h5 className="mt-3 mb-1 font-display text-[12.5px] uppercase tracking-[0.08em] text-muted">
      {children}
    </h5>
  ),
  p: ({ children }) => <p className="my-2 text-[13.5px] leading-relaxed text-text">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 text-[13.5px]">{children}</ul>,
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 text-[13.5px]">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed text-text">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  code: ({ children }) => (
    <code className="rounded bg-rail px-1 py-0.5 font-mono text-[12px] text-ink">{children}</code>
  ),
  a: ({ href, children }) => (
    <a href={href} className="text-purple-700 underline underline-offset-2">
      {children}
    </a>
  ),
}

interface MarkdownProps {
  children: string
  className?: string
}

/**
 * Renders untrusted markdown (e.g. LLM output) as styled, sanitized HTML.
 * Sanitization is mandatory: `rehype-sanitize` strips dangerous nodes/attrs.
 */
export function Markdown({ children, className }: MarkdownProps) {
  return (
    <div className={className}>
      <ReactMarkdown rehypePlugins={[rehypeSanitize]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  )
}
