import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const CLAMP_LINES = 12;

/**
 * What the user sent, as a right-aligned bubble. The text is shown as typed
 * (line breaks kept, no markdown), and a long message folds to its first
 * lines with "Show more".
 *
 * @param {object} props
 * @param {string} props.text  The message.
 * @param {string} [props.label]  A small line above the text (e.g. "Instruction").
 */
export default function UserBubble({ text, label }) {
  const bodyRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || expanded) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="max-w-full rounded-[20px] rounded-br-md border border-white/[0.06] bg-elevated px-4 py-2.5 text-[15px] leading-relaxed text-gray-100">
      {label && <p className="mb-0.5 text-xs text-gray-400">{label}</p>}
      {text && (
        <div className="relative">
          <p
            ref={bodyRef}
            className="whitespace-pre-wrap break-words"
            style={expanded ? undefined : { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: CLAMP_LINES, overflow: 'hidden' }}
          >
            {text}
          </p>
          {overflows && !expanded && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-elevated to-transparent" />
          )}
        </div>
      )}
      {(overflows || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-gray-400 transition-colors hover:text-gray-100"
        >
          {expanded ? 'Show less' : 'Show more'}
          <ChevronDown size={13} className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
        </button>
      )}
    </div>
  );
}
