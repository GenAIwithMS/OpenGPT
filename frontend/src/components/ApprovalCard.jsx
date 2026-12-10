import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';

/* ─────────────────────────────────────────────────────────
 * Approval / question card (human-in-the-loop)
 *
 * One question at a time. The stack slides vertically as you move between
 * questions (the card's height animates to fit), the step counter rolls like
 * an odometer, and the footer has a quiet Skip and a blue Continue/Send.
 * Single-choice answers auto-advance (unless autoAdvance is false);
 * multi-select waits for Continue.
 *
 * Used for: the agent's Ask_user questions and connector approvals, and chat
 * connector approvals.
 * ───────────────────────────────────────────────────────── */

const ROLL_MS = 400;
const SLIDE = '360ms cubic-bezier(0.22, 1, 0.36, 1)';

const DEFAULT_LABELS = {
  skip: 'Skip',
  continue: 'Continue',
  send: 'Send',
  customPlaceholder: 'Something else…',
  sentMessage: 'Answers sent',
};

// Odometer digits: each character that changes rolls up (or down).
function RollingDigits({ value }) {
  const prevRef = useRef(value);
  const [oldVal, setOldVal] = useState(value);
  const [newVal, setNewVal] = useState(value);
  const [rolling, setRolling] = useState(false);
  const [shifted, setShifted] = useState(false);
  const [dir, setDir] = useState('up');

  useEffect(() => {
    if (prevRef.current === value) return undefined;
    const from = prevRef.current;
    prevRef.current = value;
    const fromN = parseInt(from, 10);
    const toN = parseInt(value, 10);
    setDir(Number.isFinite(fromN) && Number.isFinite(toN) && toN < fromN ? 'down' : 'up');
    setOldVal(from);
    setNewVal(value);
    setRolling(true);
    setShifted(false);

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setShifted(true));
    });
    const done = setTimeout(() => {
      setRolling(false);
      setOldVal(value);
      setShifted(false);
    }, ROLL_MS);

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(done);
    };
  }, [value]);

  const chars = rolling ? newVal : oldVal;

  return (
    <>
      {Array.from({ length: chars.length }, (_, i) => {
        const o = oldVal[i] ?? '';
        const n = chars[i] ?? '';
        if (!rolling || o === n) return <span key={`${i}-${n}`}>{n}</span>;
        const top = dir === 'down' ? n : o;
        const bottom = dir === 'down' ? o : n;
        const restY = dir === 'down' ? '0' : '-1em';
        const startY = dir === 'down' ? '-1em' : '0';
        return (
          <span
            key={`${i}-${o}-${n}-${dir}`}
            style={{ display: 'inline-block', position: 'relative', overflow: 'hidden', height: '1em', lineHeight: '1em', verticalAlign: '-0.05em' }}
          >
            <span
              style={{
                display: 'flex',
                flexDirection: 'column',
                transition: 'transform 350ms cubic-bezier(0.4, 0, 0.2, 1)',
                transform: `translateY(${shifted ? restY : startY})`,
              }}
            >
              <span style={{ height: '1em', lineHeight: '1em' }}>{top}</span>
              <span style={{ height: '1em', lineHeight: '1em' }}>{bottom}</span>
            </span>
          </span>
        );
      })}
    </>
  );
}

/**
 * @param {object} props
 * @param {{q: string, type: 'radio'|'check', options: string[], allowCustom?: boolean}[]} props.questions
 * @param {object} [props.labels]  Copy overrides.
 * @param {string} [props.header]  Small label above the questions.
 * @param {React.ReactNode} [props.detail]  Extra details shown above the questions (e.g. arguments).
 * @param {(answers: {selected: number[], text: string}[]) => void} props.onSubmit
 * @param {() => void} [props.onSkip]  Skip pressed (defaults to advancing/closing).
 * @param {boolean} [props.submitted]  Externally mark the card answered.
 * @param {boolean} [props.busy]  A submission is in flight.
 * @param {string|null} [props.error]
 * @param {boolean} [props.resettable]
 * @param {boolean} [props.autoAdvance=true]  Single-choice auto-advance.
 */
export default function ApprovalCard({
  questions,
  labels,
  header,
  detail,
  onSubmit,
  onSkip,
  submitted = false,
  busy = false,
  error = null,
  resettable = true,
  autoAdvance = true,
}) {
  const t = { ...DEFAULT_LABELS, ...labels };
  const [qi, setQi] = useState(0);
  const [answers, setAnswers] = useState({});
  const [custom, setCustom] = useState({});
  const [sent, setSent] = useState(false);
  const [open, setOpen] = useState(true);

  const advanceTimer = useRef(null);
  const questionRefs = useRef([]);
  const measured = useRef(false);
  const [viewportH, setViewportH] = useState(undefined);
  const [trackY, setTrackY] = useState(0);
  const [animate, setAnimate] = useState(false);
  const [ready, setReady] = useState(false);

  const done = sent || submitted;
  const last = qi === questions.length - 1;
  const selected = answers[qi] ?? [];
  const hasAnswer = selected.length > 0 || Boolean(custom[qi]?.trim());

  const sync = (withAnim) => {
    const item = questionRefs.current[qi];
    if (!item) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setViewportH(item.offsetHeight);
    setTrackY(item.offsetTop);
    setAnimate(withAnim && !reduce);
  };

  useLayoutEffect(() => {
    const withAnim = measured.current;
    measured.current = true;
    sync(withAnim);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qi, answers, custom, open, done]);

  useEffect(() => {
    const id = requestAnimationFrame(() => sync(measured.current));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qi]);

  useEffect(() => () => { if (advanceTimer.current) clearTimeout(advanceTimer.current); }, []);

  const goTo = (next) => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    setQi(Math.min(Math.max(next, 0), questions.length - 1));
  };

  const submit = () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    setSent(true);
    const result = questions.map((_, i) => ({
      selected: answers[i] ?? [],
      text: (custom[i] ?? '').trim(),
    }));
    onSubmit?.(result);
  };

  const advance = () => {
    if (last) submit();
    else goTo(qi + 1);
  };

  const toggle = (index) => {
    if (done || busy) return;
    const type = questions[qi].type;
    setAnswers((current) => {
      const picked = current[qi] ?? [];
      const next = type === 'radio'
        ? [index]
        : picked.includes(index)
          ? picked.filter((item) => item !== index)
          : [...picked, index];
      return { ...current, [qi]: next };
    });
    if (type === 'radio') {
      setCustom((current) => ({ ...current, [qi]: '' }));
      if (autoAdvance) {
        if (advanceTimer.current) clearTimeout(advanceTimer.current);
        advanceTimer.current = setTimeout(() => {
          if (last) submit();
          else setQi((current) => Math.min(questions.length - 1, current + 1));
        }, 480);
      }
    }
  };

  const skip = () => {
    if (busy || done) return;
    if (onSkip) { onSkip(); return; }
    if (last) setOpen(false);
    else goTo(qi + 1);
  };

  const reset = () => {
    setQi(0);
    setAnswers({});
    setCustom({});
    setSent(false);
    setOpen(true);
    measured.current = false;
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg bg-surface px-3 py-2 text-[12.5px] font-medium text-gray-200 shadow-lg transition-colors hover:bg-white/[0.07]"
      >
        Open approval
      </button>
    );
  }

  if (done) {
    return (
      <div className="flex w-full max-w-96 items-center gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/15 py-1 pl-1 pr-2.5 text-[12.5px] font-medium text-green-300">
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-green-600 text-white">
            <Check size={11} aria-hidden="true" />
          </span>
          {t.sentMessage}
        </span>
        {resettable && (
          <button type="button" onClick={reset} className="text-[12px] font-medium text-gray-500 transition-colors hover:text-gray-200">
            Start over
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="w-full max-w-96">
      <div className="relative overflow-hidden rounded-xl border border-gray-700 bg-surface shadow-xl">
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => setOpen(false)}
          className="absolute right-2.5 top-2.5 z-10 flex h-6 w-6 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-white/[0.07] hover:text-gray-200"
        >
          <X size={14} aria-hidden="true" />
        </button>

        <div className="p-4">
          {header && <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">{header}</p>}
          {detail}

          <div className="overflow-hidden" style={{ height: viewportH, transition: animate ? `height ${SLIDE}` : undefined }} aria-live="polite">
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 26,
                transform: `translate3d(0, ${-trackY}px, 0)`,
                transition: animate ? `transform ${SLIDE}` : undefined,
                willChange: 'transform',
              }}
            >
              {questions.map((question, qIdx) => {
                const active = qIdx === qi;
                if (!ready && !active) return null;
                const picked = answers[qIdx] ?? [];
                const allowCustom = question.allowCustom !== false;
                return (
                  <div
                    key={qIdx}
                    ref={(el) => { questionRefs.current[qIdx] = el; }}
                    aria-hidden={active ? undefined : true}
                    style={{ opacity: active ? 1 : 0, transition: animate ? `opacity ${SLIDE}` : undefined, pointerEvents: active ? undefined : 'none' }}
                  >
                    <div className="pr-7 text-[14px] font-medium text-gray-100">{question.q}</div>
                    <div className="mt-2.5 flex flex-col gap-1">
                      {question.options.map((option, i) => {
                        const on = picked.includes(i);
                        return (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={on}
                            tabIndex={active ? 0 : -1}
                            onClick={() => { if (active) toggle(i); }}
                            className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center transition-colors ${
                                question.type === 'radio' ? 'rounded-full' : 'rounded-[5px]'
                              } ${on ? 'bg-blue-600 text-white' : 'text-transparent ring-1 ring-inset ring-gray-500'}`}
                            >
                              {question.type === 'radio' ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-white transition-transform" style={{ transform: on ? 'scale(1)' : 'scale(0)' }} />
                              ) : (
                                <Check size={11} aria-hidden="true" />
                              )}
                            </span>
                            <span className={`text-[13px] leading-none transition-colors ${on ? 'text-gray-100' : 'text-gray-300'}`}>
                              {option}
                            </span>
                          </button>
                        );
                      })}
                      {allowCustom && (
                        <label className="flex items-center gap-2 rounded-lg px-1.5 py-1.5">
                          <span className="h-4 w-4 shrink-0" />
                          <input
                            value={custom[qIdx] ?? ''}
                            tabIndex={active ? 0 : -1}
                            onChange={(event) => {
                              if (!active) return;
                              setCustom((current) => ({ ...current, [qIdx]: event.target.value }));
                              if (question.type === 'radio') setAnswers((current) => ({ ...current, [qIdx]: [] }));
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' && hasAnswer) {
                                event.preventDefault();
                                advance();
                              }
                            }}
                            placeholder={t.customPlaceholder}
                            aria-label="Custom answer"
                            className="min-w-0 flex-1 bg-transparent text-[13px] text-gray-100 outline-none placeholder:text-gray-500"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-700/70 px-4 py-2.5">
          <div className="flex items-center gap-1 text-gray-500">
            <button
              type="button"
              aria-label="Previous question"
              disabled={qi <= 0}
              onClick={() => goTo(qi - 1)}
              className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] transition-colors enabled:hover:text-gray-200 disabled:opacity-30"
            >
              <ChevronUp size={14} aria-hidden="true" />
            </button>
            <span className="text-[12px] font-medium tabular-nums text-gray-400" style={{ letterSpacing: '-0.1px', lineHeight: 1 }}>
              <RollingDigits value={`${qi + 1} / ${questions.length}`} />
            </span>
            <button
              type="button"
              aria-label="Next question"
              disabled={last}
              onClick={() => goTo(qi + 1)}
              className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] transition-colors enabled:hover:text-gray-200 disabled:opacity-30"
            >
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={skip}
              disabled={busy}
              className="rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-gray-300 transition-colors hover:bg-white/[0.07] disabled:opacity-50"
            >
              {t.skip}
            </button>
            <button
              type="button"
              onClick={advance}
              disabled={!hasAnswer || busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1.5 text-[12.5px] font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              {busy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
              {last ? t.send : t.continue}
            </button>
          </div>
        </div>
        {error && <p role="alert" className="px-4 pb-2.5 text-xs text-red-300">{error}</p>}
      </div>
    </div>
  );
}
