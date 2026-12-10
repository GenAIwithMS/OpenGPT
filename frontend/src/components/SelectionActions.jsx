import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  HelpCircle,
  Loader2,
  RefreshCw,
  Scissors,
  Smile,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { chatService } from '../services/api';

/* ─────────────────────────────────────────────────────────
 * Selection actions
 * A small AI bar that appears beneath text selected in a reply. Each action
 * runs on the selected passage through the backend and streams a result into
 * a panel above the bar. A rewrite can be kept (the parent replaces the
 * passage in the message and saves it) or discarded; an explanation is shown
 * and dropped.
 * ───────────────────────────────────────────────────────── */

const ACTIONS = [
  { id: 'explain', label: 'Explain', icon: HelpCircle, action: 'explain', busy: 'Explaining', kind: 'explain' },
  { id: 'improve', label: 'Improve', icon: Sparkles, action: 'improve', busy: 'Improving', kind: 'rewrite' },
  { id: 'shorten', label: 'Shorten', icon: Scissors, action: 'shorten', busy: 'Shortening', kind: 'rewrite' },
  { id: 'tone', label: 'Tone', icon: Smile, action: 'tone', busy: 'Changing tone', kind: 'rewrite' },
  { id: 'grammar', label: 'Grammar', icon: Type, action: 'grammar', busy: 'Fixing grammar', kind: 'rewrite' },
];
const PRIMARY = ACTIONS.slice(0, 2);
const MORE = ACTIONS.slice(2);

const actionButton =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] text-gray-200 transition-colors hover:bg-white/[0.07]';

/**
 * @param {object} props
 * @param {string} props.selectedText  The passage the actions run on.
 * @param {number} props.x  Anchor x, in px relative to the message wrapper.
 * @param {number} props.y  Anchor y, in px relative to the message wrapper.
 * @param {(text: string) => boolean} props.onApply  Keep a rewrite: replace the passage (returns whether it worked).
 * @param {() => void} props.onClose  Dismiss the bar.
 */
const SelectionActions = ({ selectedText, x, y, onApply, onClose }) => {
  const [mode, setMode] = useState('idle'); // idle | running | rewrite | explain
  const [busyLabel, setBusyLabel] = useState('Editing');
  const [result, setResult] = useState('');
  const [error, setError] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [expanded, setExpanded] = useState(false);

  const rootRef = useRef(null);
  const streamRef = useRef(null);
  const lastRunRef = useRef({ action: 'improve', instruction: undefined, busy: 'Improving' });

  const closeStream = () => {
    streamRef.current?.close();
    streamRef.current = null;
  };

  useEffect(() => () => closeStream(), []);

  // Escape closes; a click outside the bar closes it too.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  const run = (action, instruction, nextKind, label) => {
    closeStream();
    lastRunRef.current = { action, instruction, busy: label };
    setBusyLabel(label);
    setResult('');
    setError(null);
    setMode('running');

    streamRef.current = chatService.selectionAction(
      { text: selectedText, action, instruction: instruction || undefined },
      (event) => {
        if (event.error) {
          setError(event.error);
          setMode('idle');
          closeStream();
          return;
        }
        if (event.content) setResult((r) => r + event.content);
        if (event.done) setMode(nextKind === 'explain' ? 'explain' : 'rewrite');
      },
      (err) => {
        setError(err?.message || 'Something went wrong while editing.');
        setMode('idle');
      }
    );
  };

  const submitPrompt = (event) => {
    event.preventDefault();
    const instruction = prompt.trim();
    if (!instruction) return;
    run('custom', instruction, 'rewrite', 'Editing');
  };

  const keep = () => {
    const ok = onApply(result.trim());
    if (ok) {
      onClose();
    } else {
      setError('Could not find that passage in the message. Try selecting plain text or code.');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result);
      setError(null);
    } catch (e) {
      // clipboard may be unavailable; ignore
    }
  };

  const running = mode === 'running';
  const showPanel = mode === 'running' || mode === 'rewrite' || mode === 'explain';
  const hasPrompt = prompt.trim().length > 0;

  return (
    <div
      ref={rootRef}
      className="absolute z-30"
      style={{ left: x, top: y, transform: 'translateX(-50%)' }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="relative flex flex-col items-center">
        {showPanel && (
          <div className="absolute bottom-full left-1/2 mb-2 w-[340px] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-xl border border-gray-700 bg-sunken p-3 shadow-xl animate-menu-in">
            {mode === 'running' ? (
              <div className="flex items-center gap-2 text-xs text-gray-300">
                <Loader2 size={13} className="animate-spin" />
                <span>{busyLabel}…</span>
              </div>
            ) : (
              <div className="thin-scroll max-h-56 overflow-y-auto whitespace-pre-wrap break-words text-sm text-gray-100">
                {result || (mode === 'explain' ? 'No explanation returned.' : 'No text returned.')}
              </div>
            )}
            {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          </div>
        )}

        <div
          className="flex h-9 items-center gap-0.5 rounded-full border border-gray-700 bg-elevated px-1.5 text-gray-100 shadow-xl animate-menu-in"
          role="toolbar"
          aria-label="Selection actions"
        >
          {mode === 'idle' && (
            <>
              <form className="flex h-7 shrink-0 items-center" onSubmit={submitPrompt}>
                <input
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe edits"
                  aria-label="Describe edits"
                  className="h-7 w-32 bg-transparent px-2 text-[12.5px] text-gray-100 placeholder:text-gray-500 outline-none"
                />
              </form>

              <span className="mx-0.5 h-4 w-px shrink-0 bg-gray-600" />

              {PRIMARY.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => run(item.action, undefined, item.kind, item.busy)}
                    className={actionButton}
                  >
                    <Icon size={14} aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}

              {expanded &&
                MORE.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => run(item.action, undefined, item.kind, item.busy)}
                      className={actionButton}
                    >
                      <Icon size={14} aria-hidden="true" />
                      {item.label}
                    </button>
                  );
                })}

              <span className="mx-0.5 h-4 w-px shrink-0 bg-gray-600" />

              {hasPrompt ? (
                <button
                  type="button"
                  aria-label="Send edit instruction"
                  onClick={submitPrompt}
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-transform hover:bg-blue-500 active:scale-95"
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={expanded ? 'Show fewer actions' : 'Show more actions'}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                  className="flex size-7 shrink-0 items-center justify-center rounded-full text-gray-200 transition-colors hover:bg-white/[0.07] active:scale-95"
                >
                  <ChevronDown
                    size={15}
                    aria-hidden="true"
                    className="transition-transform duration-200"
                    style={{ transform: expanded ? 'rotate(180deg)' : 'none' }}
                  />
                </button>
              )}
            </>
          )}

          {running && (
            <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap px-2.5 text-[12.5px] text-gray-300">
              <Loader2 size={13} className="animate-spin shrink-0" />
              <span>{busyLabel}…</span>
            </span>
          )}

          {mode === 'rewrite' && (
            <>
              <button
                type="button"
                onClick={keep}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-blue-600 px-2.5 text-[12.5px] font-normal text-white transition-opacity hover:bg-blue-500 active:scale-95"
              >
                <Check size={14} aria-hidden="true" />
                Keep
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] text-gray-200 transition-colors hover:bg-white/[0.07]"
              >
                <X size={14} aria-hidden="true" />
                Discard
              </button>
              <span className="mx-0.5 h-4 w-px shrink-0 bg-gray-600" />
              <button
                type="button"
                aria-label="Try again"
                onClick={() => {
                  const last = lastRunRef.current;
                  run(last.action, last.instruction, 'rewrite', last.busy);
                }}
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-gray-300 transition-colors hover:bg-white/[0.07] hover:text-gray-100 active:scale-95"
              >
                <RefreshCw size={14} aria-hidden="true" />
              </button>
            </>
          )}

          {mode === 'explain' && (
            <>
              <button
                type="button"
                onClick={copy}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] text-gray-200 transition-colors hover:bg-white/[0.07]"
              >
                <Copy size={14} aria-hidden="true" />
                Copy
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] text-gray-200 transition-colors hover:bg-white/[0.07]"
              >
                <X size={14} aria-hidden="true" />
                Close
              </button>
            </>
          )}
        </div>

        {mode === 'idle' && error && (
          <div className="mt-1 max-w-[280px] rounded-md border border-red-900/60 bg-red-950/60 px-2 py-1 text-center text-[11px] text-red-300">
            {error}
          </div>
        )}
      </div>
    </div>
  );
};

export default SelectionActions;
