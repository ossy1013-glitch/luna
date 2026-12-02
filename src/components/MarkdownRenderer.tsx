import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
}

function CodeBlock({ className, children }: { className?: string; children: string }) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w+-]+)/.exec(className || '');
  const lang = langMatch?.[1] || '';

  let highlighted = children;
  try {
    if (lang && hljs.getLanguage(lang)) {
      highlighted = hljs.highlight(children, { language: lang }).value;
    } else {
      highlighted = hljs.highlightAuto(children).value;
    }
  } catch {
    highlighted = children;
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(children);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3.5 rounded-xl overflow-hidden border border-[#2A2A34] bg-[#141418] text-[#F2F2F6] shadow-2xs">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-[#2A2A34] bg-[#0E0E12] text-xs text-[#9492A2]">
        <span className="font-mono lowercase">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#9492A2] hover:text-[#F2F2F6] transition-colors duration-150"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono">
        <code dangerouslySetInnerHTML={{ __html: highlighted }} />
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content, isStreaming = false }: MarkdownRendererProps) {
  return (
    <div className="luna-markdown text-[15px] text-[#14131A] dark:text-[#F2F2F6] break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table({ children }) {
            return (
              <div className="luna-table-wrap">
                <table>{children}</table>
              </div>
            );
          },
          code({ className, children, ...props }) {
            const raw = String(children).replace(/\n$/, '');
            const isBlock = Boolean(className) || raw.includes('\n');
            if (isBlock) {
              return <CodeBlock className={className}>{raw}</CodeBlock>;
            }
            return (
              <code
                className="px-1.5 py-0.5 rounded-md bg-[#F1F0F6] dark:bg-[#202027] text-[#7C52DC] dark:text-[#C4AEFF] font-mono text-[13px]"
                {...props}
              >
                {children}
              </code>
            );
          },
          a({ href, children }) {
            const safeHref =
              href && (href.startsWith('https://') || href.startsWith('http://')) ? href : '#';
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#7C52DC] dark:text-[#B8A0FF] underline underline-offset-2 hover:opacity-80 transition-opacity"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
      {isStreaming && content.length > 0 && <span className="luna-streaming-caret" aria-hidden="true" />}
    </div>
  );
}
