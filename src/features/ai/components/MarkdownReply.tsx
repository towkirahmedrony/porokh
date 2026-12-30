import { isValidElement, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
import 'katex/dist/katex.min.css';

import { useLanguage } from '@/shared/i18n/LanguageProvider';

const nodeToText = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join('');
  if (isValidElement(node)) {
    return nodeToText((node.props as { children?: ReactNode }).children);
  }
  return '';
};

const languageOf = (node: ReactNode): string => {
  const first = Array.isArray(node) ? node[0] : node;
  if (!isValidElement(first)) return '';
  const className = (first.props as { className?: unknown }).className;
  if (typeof className !== 'string') return '';
  const match = /language-([\w-]+)/.exec(className);
  return match ? match[1] : '';
};

const CodeBlock = ({ children, ...props }: ComponentPropsWithoutRef<'pre'>) => {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const raw = nodeToText(children).replace(/\n$/, '');
  const language = languageOf(children);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
    } catch {
      const area = document.createElement('textarea');
      area.value = raw;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="ai-code-block my-3 max-w-full overflow-hidden rounded-xl border border-border-color bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border-color bg-secondary px-3 py-1.5">
        <span className="truncate text-[11px] font-medium text-text-secondary">
          {language || t('ai.codeBlock')}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? t('ai.copied') : t('ai.copyCode')}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-text-primary transition hover:bg-app active:scale-95"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {copied ? t('ai.copied') : t('ai.copyCode')}
        </button>
      </div>
      <pre {...props} className="max-w-full overflow-x-auto p-3 text-[13px] leading-6">
        {children}
      </pre>
    </div>
  );
};

const markdownComponents: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  table: ({ node: _node, ...props }) => (
    <div className="ai-table-wrap">
      <table {...props} />
    </div>
  ),
  pre: ({ node: _node, children, ...props }) => <CodeBlock {...props}>{children}</CodeBlock>,
};

export const MarkdownReply = ({ content }: { content: string }) => (
  <div className="ai-markdown min-w-0 max-w-full break-words text-[15px] text-text-primary">
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
      components={markdownComponents}
    >
      {content}
    </ReactMarkdown>
  </div>
);
