import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { Link } from 'react-router-dom';
import { Loader2, Copy, Check, ThumbsUp, ThumbsDown, RotateCcw, Pencil, BookmarkCheck, Plug, Wrench, Sparkles } from 'lucide-react';
import { isPick, loadPickable, pickable, pickLabel, SKILL, CONNECTOR } from '../lib/mentions';
import { OPEN_SETTINGS_EVENT } from './ModelPicker';
import AttachmentCard from './AttachmentCard';
import ThinkingIndicator from './ThinkingIndicator';
import ResearchCard from './ResearchCard';
import ReportCard from './ReportCard';
import ChatApprovalCard from './ChatApprovalCard';
import { CodeBlock, CodeBlockCode, CodeBlockGroup, CopyButton } from './ui/code-block';
import CitationChip from './CitationChip';
import SelectionActions from './SelectionActions';
import { cleanTableRows, parseCitation, stripCitationMarkers, withSourceTag } from '../lib/citations';

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Replace the `occurrence`-th copy of `target` in `content` (0-based). Falls
// back to a whitespace-tolerant match, since a selection taken from rendered
// markdown can differ from the source in line breaks and spacing. Returns
// null when the passage can't be found (e.g. it spans inline formatting).
function replaceOccurrence(content, target, replacement, occurrence = 0) {
  if (!target) return null;
  const positions = [];
  for (let i = content.indexOf(target); i !== -1; i = content.indexOf(target, i + target.length)) {
    positions.push(i);
  }
  if (positions.length) {
    const at = positions[Math.min(Math.max(occurrence, 0), positions.length - 1)];
    return content.slice(0, at) + replacement + content.slice(at + target.length);
  }
  const words = target.split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (!words.length) return null;
  const match = new RegExp(words.join('\\s+')).exec(content);
  return match ? content.slice(0, match.index) + replacement + content.slice(match.index + match[0].length) : null;
}

function nodeToString(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(nodeToString).join('');
  if (node && node.props && node.props.children) return nodeToString(node.props.children);
  return '';
}

const btnClass =
  'inline-flex items-center justify-center p-1.5 rounded-md text-gray-400 transition-colors hover:bg-white/5 hover:text-gray-200';

/** The @ and / picks a message was sent with (a connected app, a tool, a skill). */
function PickChips({ tools }) {
  const picks = (tools || []).filter(isPick);
  const needsNames = picks.some((k) => !k.startsWith(SKILL)) && !pickable().connectors;
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (needsNames) loadPickable().then(() => setLoaded((n) => n + 1)).catch(() => {});
  }, [needsNames]);
  if (!picks.length) return null;
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {picks.map((key) => {
        const Icon = key.startsWith(SKILL) ? Sparkles : key.startsWith(CONNECTOR) ? Plug : Wrench;
        return (
          <span key={key} className="flex items-center gap-1 rounded-full border border-gray-600/60 px-2 py-0.5 text-xs text-gray-300">
            <Icon size={12} className="shrink-0" />
            <span className="truncate max-w-[12rem]">{pickLabel(key)}</span>
          </span>
        );
      })}
    </div>
  );
}

function UserActions({ content, onEdit }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      // clipboard may be unavailable; ignore
    }
  };

  return (
    <div className="mt-2 flex items-center gap-1 justify-end">
      <button
        type="button"
        onClick={handleCopy}
        title="Copy"
        aria-label="Copy"
        className={`${btnClass} ${copied ? 'text-green-400' : ''}`}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied && <span className="text-xs ml-1">Copied</span>}
      </button>
      <button
        type="button"
        onClick={onEdit}
        title="Edit"
        aria-label="Edit"
        className={btnClass}
      >
        <Pencil size={15} />
      </button>
    </div>
  );
}

function MessageActions({ content, onRegenerate, model, autoModel }) {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState(null); // 'like' | 'dislike'

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      // clipboard may be unavailable; ignore
    }
  };

  const btn = btnClass;

  return (
    // -ml-1.5 lines the first icon up with the reply's text (buttons have 6px padding)
    <div className="mt-2 -ml-1.5 flex items-center gap-1">
      <button
        type="button"
        onClick={handleCopy}
        title="Copy"
        aria-label="Copy"
        className={`${btn} ${copied ? 'text-green-400' : ''}`}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied && <span className="text-xs ml-1">Copied</span>}
      </button>
      <button
        type="button"
        title="Helpful"
        aria-label="Helpful"
        onClick={() => setFeedback(feedback === 'like' ? null : 'like')}
        className={`${btn} ${feedback === 'like' ? 'text-green-400' : ''}`}
      >
        <ThumbsUp size={15} />
      </button>
      <button
        type="button"
        title="Not helpful"
        aria-label="Not helpful"
        onClick={() => setFeedback(feedback === 'dislike' ? null : 'dislike')}
        className={`${btn} ${feedback === 'dislike' ? 'text-red-400' : ''}`}
      >
        <ThumbsDown size={15} />
      </button>
      {onRegenerate && (
        <button
          type="button"
          title="Regenerate"
          aria-label="Regenerate"
          onClick={() => onRegenerate()}
          className={btn}
        >
          <RotateCcw size={15} />
        </button>
      )}
      {model && (
        <span className="ml-2 truncate text-xs text-gray-400" title={autoModel ? `Auto picked ${model}` : model}>
          {autoModel ? 'Auto · ' : ''}{model.split('/').pop()}
        </span>
      )}
    </div>
  );
}

// Links written by the backend's citation pass carry a title attribute
// ("Page title (date)"); ordinary markdown links the model writes do not.
const isCitation = (el) => React.isValidElement(el) && el.type === MarkdownLink && !!el.props.title;

const MarkdownLink = ({ href, title, children }) => {
  if (title) {
    return <CitationChip sources={[parseCitation({ href, title, label: nodeToString(children) })]} />;
  }
  // A link to another chat (from chat history search) opens it in the app.
  if (typeof href === 'string' && /^\/chat\/[\w-]+$/.test(href)) {
    return <Link to={href} className="text-blue-400 hover:text-blue-300 underline break-words">{children}</Link>;
  }
  return (
    <a
      href={withSourceTag(href)}
      target="_blank"
      rel="noopener noreferrer"
      className="text-blue-400 hover:text-blue-300 underline break-words"
    >
      {children}
    </a>
  );
};

// Adjacent citation links (only whitespace between them) collapse into one
// chip that reads "Site +N", like the sources pill in ChatGPT.
const groupCitations = (children) => {
  const items = React.Children.toArray(children);
  if (!items.some(isCitation)) return children;
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length === 0) return;
    out.push(
      <CitationChip
        key={`cite-${out.length}`}
        sources={run.map((el) =>
          parseCitation({ href: el.props.href, title: el.props.title, label: nodeToString(el.props.children) })
        )}
      />
    );
    run = [];
  };
  items.forEach((item, i) => {
    if (isCitation(item)) {
      run.push(item);
      return;
    }
    const next = items[i + 1];
    if (run.length && typeof item === 'string' && item.trim() === '' && isCitation(next)) return;
    flush();
    out.push(item);
  });
  flush();
  return out;
};

// Tables hold data, not sources: every link (citation chip or plain) that
// lands in a cell is removed outright.
const isLink = (el) => React.isValidElement(el) && el.type === MarkdownLink;
const withoutCitations = (children) => {
  const items = React.Children.toArray(children);
  if (!items.some(isLink)) return children;
  return items.filter((item) => !isLink(item));
};

// True inside a message that is still streaming: code blocks skip syntax
// highlighting until the reply is complete.
const StreamingContext = React.createContext(false);

// --- Tables -----------------------------------------------------------------
// Borderless layout: bold header, thin row dividers, text columns left and
// numeric columns right. Cells wrap so a table always fits the message width
// instead of scrolling.
const TableContext = React.createContext([]);

const NUMERIC_CELL = /^[\s$€£₹+\-−–—(]*\d[\d.,]*\s*(%|[kKmMbB]n?|x)?\)?$/;
const PLACEHOLDER_CELL = /^([-–—]*|n\/?a|tbd|tba)$/i;

const hastText = (node) =>
  node.type === 'text' ? node.value : (node.children || []).map(hastText).join('');

// Which columns hold only numbers (or placeholders like "—"), from the table's
// syntax tree so every cell in the column can agree on its alignment.
const numericColumns = (tableNode) => {
  const rows = [];
  for (const section of tableNode?.children || []) {
    if (section.tagName !== 'tbody') continue;
    for (const tr of section.children || []) {
      if (tr.tagName === 'tr') rows.push(tr.children.filter((c) => c.tagName === 'td'));
    }
  }
  const count = Math.max(0, ...rows.map((r) => r.length));
  return Array.from({ length: count }, (_, i) => {
    let numeric = 0;
    for (const row of rows) {
      const text = row[i] ? hastText(row[i]).trim() : '';
      if (NUMERIC_CELL.test(text)) numeric += 1;
      else if (!PLACEHOLDER_CELL.test(text)) return false;
    }
    return numeric > 0;
  });
};

// Cells wrap between words so a table normally fits the message column; the
// wrapper only scrolls (itself, never the page) if whole words cannot fit.
const MarkdownTable = ({ node, children }) => (
  <TableContext.Provider value={numericColumns(node)}>
    <div className="thin-scroll my-4 w-full overflow-x-auto">
      <table className="w-full table-auto border-collapse text-[15px]">{children}</table>
    </div>
  </TableContext.Provider>
);

const TableRow = ({ children }) => {
  let col = 0;
  return (
    <tr className="border-b border-gray-700/60 last:border-b-0">
      {React.Children.map(children, (child) =>
        React.isValidElement(child) ? React.cloneElement(child, { colIndex: col++ }) : child
      )}
    </tr>
  );
};

const TableCell = ({ as: Tag, style, colIndex, children }) => {
  const numeric = React.useContext(TableContext);
  const explicit = style?.textAlign;
  const align =
    explicit === 'center' || explicit === 'right' ? explicit : numeric[colIndex] ? 'right' : 'left';
  const base = 'px-3 py-2.5 align-top leading-6 break-words';
  return Tag === 'th' ? (
    <th style={{ textAlign: align }} className={`${base} whitespace-nowrap font-semibold text-gray-100`}>
      {children}
    </th>
  ) : (
    <td style={{ textAlign: align }} className={`${base} text-gray-100`}>
      {withoutCitations(children)}
    </td>
  );
};

const StreamingCodeBlock = ({ lang, text }) => {
  const streaming = React.useContext(StreamingContext);
  return (
    <CodeBlock>
      <CodeBlockGroup>
        <span className="text-xs text-gray-400">{lang}</span>
      </CodeBlockGroup>
      <CopyButton value={text} />
      <CodeBlockCode code={text} language={lang} theme="github-dark" highlight={!streaming} />
    </CodeBlock>
  );
};

export const markdownComponents = {
  pre: ({ children }) => <>{children}</>,
  code: ({ node, className, children, ...props }) => {
    const match = /language-(\w+)/.exec(className || '');
    const text = nodeToString(children).replace(/\n$/, '');
    const isBlock = !!match || text.includes('\n');

    if (!isBlock) {
      return (
        <code
          className="bg-[#1a1b1e] px-1.5 py-0.5 rounded text-sm font-mono text-gray-200"
          {...props}
        >
          {children}
        </code>
      );
    }

    const lang = match ? match[1] : 'text';
    return (
      <StreamingCodeBlock lang={lang} text={text} />
    );
  },
  p: ({ children }) => (
    <p className="mb-3 last:mb-0 leading-7 text-gray-100 whitespace-pre-wrap break-words">
      {groupCitations(children)}
    </p>
  ),
  ul: ({ children }) => (
    <ul className="list-disc ml-6 mb-3 space-y-1 text-gray-100">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal ml-6 mb-3 space-y-1 text-gray-100">
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="leading-7 text-gray-100">{groupCitations(children)}</li>
  ),
  h1: ({ children }) => (
    <h1 className="text-2xl font-bold mb-3 mt-4 text-gray-100">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-xl font-bold mb-3 mt-4 text-gray-100">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-lg font-bold mb-2 mt-3 text-gray-100">{children}</h3>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-4 border-gray-600 pl-4 my-3 italic text-gray-300">
      {children}
    </blockquote>
  ),
  table: MarkdownTable,
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: TableRow,
  th: (props) => <TableCell as="th" {...props} />,
  td: (props) => <TableCell as="td" {...props} />,
  a: MarkdownLink,
  strong: ({ children }) => (
    <strong className="font-semibold text-gray-100">{children}</strong>
  ),
  br: () => <br />,
};

const remarkPlugins = [remarkGfm];
const rehypePlugins = [rehypeRaw, rehypeSanitize];

// One message. Memoized so a streaming token only re-renders the message it
// belongs to, not every message's markdown.
const MessageItem = memo(function MessageItem({
  message,
  index,
  progress,
  openView,
  canRegenerate,
  onRegenerate,
  onEditMessage,
  onReplaceMessage,
  onOpenResearch,
}) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');

  // Text selected inside a reply, with where to anchor the action bar (px
  // relative to the message wrapper) and which occurrence of the text it is.
  const proseRef = useRef(null);
  const wrapRef = useRef(null);
  const [selection, setSelection] = useState(null);

  const isUser = message.type === 'human';
  const isResearch = !isUser && message.tool_used === 'deep_research' && !!message.research;
  // A research report is shown as a card that opens in the side panel; a
  // failed run's error text stays inline like a normal answer.
  const asReportCard = isResearch && !!message.content.trim() && !message.content.startsWith('⚠️');

  // Track text selected in this reply. The bar shows only for a non-empty
  // selection that starts inside the message body; an empty selection (a click
  // elsewhere) leaves it alone so the bar's own buttons stay usable.
  useEffect(() => {
    if (isUser || message.streaming) return undefined;
    const handler = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const container = proseRef.current;
      if (!container || !container.contains(range.commonAncestorContainer)) return;
      const text = sel.toString().trim();
      if (!text) return;
      const rects = Array.from(range.getClientRects()).filter((r) => r.width || r.height);
      const last = rects[rects.length - 1];
      const box = wrapRef.current?.getBoundingClientRect();
      if (!last || !box) return;
      // How many copies of the selection already appeared before it (rendered
      // text keeps source order), so the right copy is replaced in the source.
      const pre = document.createRange();
      pre.selectNodeContents(container);
      pre.setEnd(range.startContainer, range.startOffset);
      const before = pre.toString();
      let occurrence = 0;
      for (let i = before.indexOf(text); i !== -1; i = before.indexOf(text, i + text.length)) occurrence += 1;
      setSelection({
        text,
        occurrence,
        x: Math.round(last.left - box.left + last.width / 2),
        y: Math.round(last.bottom - box.top + 10),
      });
    };
    document.addEventListener('selectionchange', handler);
    return () => document.removeEventListener('selectionchange', handler);
  }, [isUser, message.streaming]);

  // Keep a rewrite: swap the selected passage in the message and save it.
  // Returns whether the passage was found in the source.
  const applyRewrite = (replacement) => {
    if (!selection) return false;
    const next = replaceOccurrence(message.content, selection.text, replacement, selection.occurrence);
    if (next == null) return false;
    onReplaceMessage(index, next);
    setSelection(null);
    return true;
  };

  const cancelEdit = () => {
    setEditing(false);
    setEditValue('');
  };

  const commitEdit = () => {
    const value = editValue;
    cancelEdit();
    if (value.trim() && value !== message.content) {
      onEditMessage(value, index);
    }
  };

  // Edit mode for user messages
  if (isUser && editing) {
    return (
      <div className="py-4 px-4">
        <div className="max-w-3xl mx-auto flex justify-end">
          <div className="w-full max-w-[80%]">
            <textarea
              className="w-full resize-none rounded-lg border border-gray-600 bg-[#1a1b1e] p-3 text-sm text-gray-100 outline-none focus:border-gray-400"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              rows={Math.min(12, editValue.split('\n').length + 1)}
              aria-label="Edit message"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  commitEdit();
                } else if (e.key === 'Escape') {
                  cancelEdit();
                }
              }}
            />
            <div className="mt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={cancelEdit}
                className="px-3 py-1 text-xs rounded-md text-gray-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={commitEdit}
                className="px-3 py-1 text-xs rounded-md bg-blue-600 text-white hover:bg-blue-500"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const bubbleInner = (
    <div ref={proseRef} className="prose prose-invert max-w-none min-w-0">
      {isResearch && (
        <ResearchCard
          events={message.research}
          running={!!message.streaming && !asReportCard}
          active={openView === 'activity'}
          onOpen={() => onOpenResearch(index, 'activity')}
        />
      )}

      {asReportCard && (
        <ReportCard
          content={message.content}
          writing={!!message.streaming}
          active={openView === 'report'}
          onOpen={() => onOpenResearch(index, 'report')}
        />
      )}

      {message.streaming && progress?.toolName === 'chat' && !progress.answering && (
        <ThinkingIndicator
          label={progress.current}
          reasoning={progress.reasoning}
        />
      )}

      {message.approvals?.map((approval) => (
        <ChatApprovalCard key={approval.id} approval={approval} />
      ))}

      {message.streaming && progress?.isStreaming && progress.steps && (
        <div className="mb-3 rounded-md border border-gray-700 bg-[#1a1b1e]/60 p-3">
          <div className="flex items-center gap-2 text-sm text-gray-300">
            <Loader2 size={15} className="animate-spin text-blue-400 shrink-0" />
            <span className="font-medium">
              {progress.current || 'Thinking...'}
            </span>
          </div>

          {progress.steps?.length > 0 && (
            <div className="mt-1.5 space-y-1">
              {progress.steps.map((s) => (
                <div key={s.label} className="flex items-center gap-2 text-xs">
                  <span
                    className={
                      s.status === 'completed'
                        ? 'text-green-400'
                        : s.status === 'in-progress'
                        ? 'text-gray-200'
                        : 'text-gray-600'
                    }
                  >
                    •
                  </span>
                  <span
                    className={
                      s.status === 'in-progress'
                        ? 'text-gray-200'
                        : s.status === 'completed'
                        ? 'text-gray-400'
                        : 'text-gray-600'
                    }
                  >
                    {s.label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!asReportCard && (
        <StreamingContext.Provider value={!!message.streaming}>
          <ReactMarkdown
            remarkPlugins={remarkPlugins}
            rehypePlugins={rehypePlugins}
            components={markdownComponents}
          >
            {cleanTableRows(message.streaming ? stripCitationMarkers(message.content) : message.content)}
          </ReactMarkdown>
        </StreamingContext.Provider>
      )}
      {message.streaming && !isResearch && (
        <span className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-gray-400 animate-pulse" />
      )}
    </div>
  );

  // User messages: actions live below the bubble (not inside it)
  if (isUser) {
    const attachments = message.attachments;
    return (
      <div className="py-3 px-4">
        <div className="max-w-3xl mx-auto flex justify-end">
          <div className="max-w-[80%] flex flex-col items-end gap-1">
            {attachments && attachments.length > 0 && (
              <div className="flex flex-wrap justify-end gap-2.5 mb-1">
                {attachments.map((att, i) => (
                  <AttachmentCard key={`${att.name}-${i}`} attachment={att} />
                ))}
              </div>
            )}
            <PickChips tools={message.tools} />
            <div className="px-4 py-3 rounded-2xl bg-[#2a2b32] text-gray-100">
              {bubbleInner}
            </div>
            <UserActions
              content={message.content}
              onEdit={() => {
                setEditValue(message.content);
                setEditing(true);
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="py-3 px-4">
      <div className="max-w-3xl mx-auto flex justify-start">
        <div className="w-full min-w-0 px-4 py-1 rounded-lg text-gray-100">
          <div ref={wrapRef} className="relative">
            {bubbleInner}
            {selection && !message.streaming && (
              <SelectionActions
                key={`${selection.x}-${selection.y}-${selection.occurrence}`}
                selectedText={selection.text}
                x={selection.x}
                y={selection.y}
                onApply={applyRewrite}
                onClose={() => setSelection(null)}
              />
            )}
          </div>
          {message.memory_updated && !message.streaming && (
            <button type="button"
              onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: 'personalization:memory' }))}
              className="mt-2 flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-200">
              <BookmarkCheck size={13} aria-hidden="true" /> Memory updated
            </button>
          )}
          <MessageActions
            content={message.content}
            onRegenerate={canRegenerate ? onRegenerate : undefined}
            model={message.model}
            autoModel={message.autoModel}
          />
        </div>
      </div>
    </div>
  );
});

/**
 * The conversation: user and assistant messages with markdown, code blocks,
 * citations, research and report cards, approval cards, and per-message
 * actions (copy, edit, regenerate). Scrolls to the newest message.
 *
 * @param {object} props
 * @param {object[]} props.messages  From `useChat`: `{id, type: 'human'|'ai', content, streaming?, research?, approvals?, model?, autoModel?, memory_updated?}`.
 * @param {boolean} props.loading  Loading a thread's history.
 * @param {boolean} props.streaming  A reply is being written.
 * @param {object|null} props.streamingProgress  The live status for the message being written (thinking, steps).
 * @param {() => void} props.onRegenerate  Regenerate the last answer.
 * @param {(text: string, index: number) => void} props.onEditMessage  Edit a user message and answer again.
 * @param {(index: number, content: string) => void} props.onReplaceMessage  Save a reply after keeping a selection rewrite.
 * @param {(index: number, view: 'activity'|'report') => void} props.onOpenResearch  Open a research run in the side panel.
 * @param {{index: number, view: string}|null} props.openResearch  What the side panel shows.
 */
const MessageList = ({ messages, loading, streaming, streamingProgress, onRegenerate, onEditMessage, onReplaceMessage, onOpenResearch, openResearch }) => {
  const messagesEndRef = useRef(null);

  // Stable callbacks so memoized messages don't re-render when App does.
  const handlersRef = useRef({});
  handlersRef.current = { onRegenerate, onEditMessage, onReplaceMessage, onOpenResearch };
  const handleRegenerate = useCallback(() => handlersRef.current.onRegenerate?.(), []);
  const handleEdit = useCallback((value, index) => handlersRef.current.onEditMessage?.(value, index), []);
  const handleReplace = useCallback((index, content) => handlersRef.current.onReplaceMessage?.(index, content), []);
  const handleOpenResearch = useCallback((index, view) => handlersRef.current.onOpenResearch?.(index, view), []);

  useEffect(() => {
    // Always keep the latest content in view: initial load, switching between
    // conversations, sending a new message, and live streaming.
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [messages, streaming]);

  // Regenerate always redoes the latest answer, so only that one offers it.
  let lastAiIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].type === 'ai') {
      lastAiIndex = i;
      break;
    }
  }

  return (
    <div className="flex-1 overflow-y-auto">
      {messages.map((message, index) => (
        <MessageItem
          key={message.id ?? index}
          message={message}
          index={index}
          progress={message.streaming ? streamingProgress : null}
          openView={openResearch?.index === index ? openResearch.view : null}
          canRegenerate={index === lastAiIndex && !message.streaming && !loading}
          onRegenerate={handleRegenerate}
          onEditMessage={handleEdit}
          onReplaceMessage={handleReplace}
          onOpenResearch={handleOpenResearch}
        />
      ))}

      {loading && !streaming && (
        <div className="py-4 px-4">
          <div className="max-w-3xl mx-auto flex justify-start">
            <div className="flex items-center gap-2">
              <Loader2 className="animate-spin text-gray-400" size={20} />
              <span className="text-gray-400">Thinking...</span>
            </div>
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
};

export default MessageList;
