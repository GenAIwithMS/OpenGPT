import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import {
  Bot, CalendarClock, Check, CheckCircle2, Circle, Copy, MessageCircleQuestion, ShieldQuestion, X, Loader2,
} from 'lucide-react';
import { agentService } from '../../services/api';
import { markdownComponents } from '../MessageList';
import { PickChips } from '../PickChip';
import AgentInput from './AgentInput';
import ApprovalQuestions from '../ApprovalCard';
import WorkLog from './WorkLog';
import { ScheduleDialog, SchedulesList } from './Schedules';

const STATUS = {
  queued: { label: 'Queued', className: 'bg-gray-600/40 text-gray-200' },
  running: { label: 'Working', className: 'bg-blue-500/15 text-blue-200' },
  waiting: { label: 'Needs you', className: 'bg-amber-500/15 text-amber-200' },
  done: { label: 'Done', className: 'bg-green-500/15 text-green-200' },
  failed: { label: 'Failed', className: 'bg-red-500/15 text-red-200' },
  stopped: { label: 'Stopped', className: 'bg-gray-600/40 text-gray-200' },
  interrupted: { label: 'Interrupted', className: 'bg-gray-600/40 text-gray-200' },
  expired: { label: 'Expired', className: 'bg-gray-600/40 text-gray-200' },
};
const ACTIVE = new Set(['queued', 'running']);
const EXAMPLES = [
  'Find the three most discussed AI papers this week and summarise each in two lines.',
  'Check my open GitHub issues and draft a short status update.',
  'Compare the weather in London and Lahore for the next three days.',
];

export const StatusPill = ({ status }) => {
  const s = STATUS[status] || STATUS.queued;
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}>{s.label}</span>;
};

const Markdown = ({ children, small = false }) => (
  <div className={`prose prose-invert max-w-none min-w-0 break-words ${small ? 'prose-sm' : ''}`}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} components={markdownComponents}>
      {children || ''}
    </ReactMarkdown>
  </div>
);

// ---------------------------------------------------------------- new task

const NewTask = ({ onCreated }) => {
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const start = async (e, text = task, picks = []) => {
    e?.preventDefault();
    if (!text.trim() || busy) return false;
    setBusy(true);
    setError(null);
    try {
      const session = await agentService.create(text.trim(), picks);
      onCreated(session.id);
      return true;
    } catch (err) {
      setError(err.message);
      setBusy(false);
      return false;
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5"><Bot size={20} /></span>
          <div>
            <h1 className="text-xl font-semibold text-gray-100">What should the agent do?</h1>
            <p className="text-sm text-gray-400">
              It works in the background with your connected apps and tools, and asks before it changes anything.
            </p>
          </div>
        </div>
        <AgentInput text={task} onTextChange={setTask} busy={busy} autoFocus
          placeholder="Describe the task. Say what you want at the end, e.g. a summary, a draft or a list."
          onSend={(text, picks) => { setTask(text); return start(null, text, picks); }} />
        {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
        <div className="mt-6 space-y-0.5">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500 pb-1.5">Examples</p>
          {EXAMPLES.map((example) => (
            <button key={example} type="button" onClick={() => setTask(example)}
              className="-mx-3 block w-[calc(100%+1.5rem)] rounded-lg px-3 py-1.5 text-left text-sm text-gray-400 transition-colors hover:bg-white/[0.04] hover:text-gray-100">
              {example}
            </button>
          ))}
        </div>
        <SchedulesList onOpenSession={onCreated} />
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- timeline pieces

const UserBubble = ({ label, text, picks }) => (
  <div className="flex flex-col items-end gap-1">
    <PickChips picks={picks} />
    <div className="max-w-[85%] rounded-2xl bg-elevated px-4 py-2.5 text-sm text-gray-100">
      {label && <p className="mb-0.5 text-xs text-gray-400">{label}</p>}
      {text && <p className="whitespace-pre-wrap break-words">{text}</p>}
    </div>
  </div>
);

// The plan for a task or instruction: its own card, above the work.
const Plan = ({ plan }) => (
  <div className="rounded-xl border border-gray-700/70 p-3">
    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">Plan</p>
    <ol className="space-y-1.5">
      {plan.steps.map((step, i) => (
        <li key={i} className="flex items-start gap-2 text-sm">
          {i < plan.completed
            ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-300" />
            : <Circle size={16} className="mt-0.5 shrink-0 text-gray-500" />}
          <span className={i < plan.completed ? 'text-gray-400' : 'text-gray-100'}>{step}</span>
        </li>
      ))}
    </ol>
  </div>
);

// The agent's answer, like a chat reply, with Copy.
const Answer = ({ text, streaming = false }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  };
  return (
    <div className="group">
      <Markdown>{text}</Markdown>
      {streaming
        ? <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-gray-400 align-middle" />
        : text && (
          <button type="button" onClick={copy} title="Copy"
            className="mt-1 rounded-md p-1.5 text-gray-500 hover:bg-white/[0.04] hover:text-gray-200">
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
        )}
    </div>
  );
};

const QuestionCard = ({ question, answer, current, sessionId, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const send = async (text) => {
    if (!text || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await agentService.answer(sessionId, text.trim());
      onChanged();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  // Past questions stay in the timeline as a compact, read-only note.
  if (!current) {
    return (
      <div className="rounded-xl border border-gray-700/70 p-3 text-sm">
        <p className="flex items-start gap-2 text-gray-100">
          <MessageCircleQuestion size={16} className="mt-0.5 shrink-0 text-amber-300" />
          <span className="whitespace-pre-wrap">{question}</span>
        </p>
        {answer && <p className="mt-2 pl-6 text-gray-400">You answered: {answer}</p>}
      </div>
    );
  }

  // The live question: a free-text answer in the shared approval card.
  return (
    <ApprovalQuestions
      header="The agent needs your input"
      questions={[{ q: question, type: 'radio', options: [], allowCustom: true }]}
      busy={busy}
      error={error}
      resettable={false}
      onSkip={() => send('Please continue with your best judgment.')}
      onSubmit={(answers) => send(answers[0].text)}
    />
  );
};

const AgentApprovalCard = ({ approval, decision, current, sessionId, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const decide = async (value) => {
    setBusy(true);
    setError(null);
    try {
      await agentService.decide(sessionId, value);
      onChanged();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const argumentsBlock = approval.arguments && approval.arguments !== '{}' ? (
    <pre className="thin-scroll mb-3 max-h-40 overflow-auto rounded-lg bg-black/30 p-2.5 font-mono text-[11px] text-gray-200">{approval.arguments}</pre>
  ) : null;

  if (!current) {
    return (
      <div className="rounded-xl border border-gray-700/70 text-sm">
        <div className="flex items-center gap-2 px-3 pt-3">
          <ShieldQuestion size={16} className="shrink-0 text-amber-300" />
          <p className="min-w-0 flex-1 font-medium text-gray-100">
            {approval.tool}
            <span className="ml-2 font-normal text-gray-400">{approval.connector}</span>
          </p>
          {decision && (
            <span className={`flex items-center gap-1 text-xs ${decision === 'deny' ? 'text-red-300' : 'text-green-300'}`}>
              {decision === 'deny' ? <X size={13} /> : <Check size={13} />}{decision === 'deny' ? 'Denied' : 'Allowed'}
            </span>
          )}
        </div>
        {argumentsBlock && <div className="px-3 py-2.5">{argumentsBlock}</div>}
      </div>
    );
  }

  return (
    <ApprovalQuestions
      header={`${approval.connector} · approve an action`}
      questions={[{
        q: `Allow ${approval.tool}?`,
        type: 'radio',
        options: ['Allow', 'Deny'],
        allowCustom: false,
      }]}
      detail={argumentsBlock}
      autoAdvance={false}
      busy={busy}
      error={error}
      resettable={false}
      onSkip={() => decide('deny')}
      onSubmit={(answers) => decide(answers[0].selected[0] === 0 ? 'allow' : 'deny')}
    />
  );
};

// Turn the event list into timeline items, like a chat: the user's task or
// instruction, its plan (a card, updated in place), the agent's work for it
// (notes and tool calls, in one folding log), then its answer. A question or an approval stands on its
// own between pieces of work.
function buildTimeline(events, session) {
  const items = [];
  const calls = new Map();
  let openQuestion = null;
  let openApproval = null;
  let plan = null;   // the plan card of the current task or instruction
  let work = null;   // the work log being filled
  const workFor = (e) => {
    if (!work) {
      work = { key: `work-${e.seq}`, kind: 'work', steps: [], from: e.at, to: e.at };
      items.push(work);
    }
    work.to = e.at || work.to;
    return work;
  };
  const endWork = () => { work = null; };

  for (const e of events) {
    const d = e.data || {};
    if (e.type === 'task' || e.type === 'instruction') {
      endWork();
      plan = null;
      items.push({ key: e.seq, kind: 'user', label: e.type === 'task' ? 'Task' : 'Instruction', text: d.text, picks: d.picks });
    } else if (e.type === 'plan') {
      if (plan) plan.plan = d;
      else {
        // The card goes before the work it belongs to.
        plan = { key: `plan-${e.seq}`, kind: 'plan', plan: d };
        if (work && !work.steps.length) items.splice(items.indexOf(work), 0, plan);
        else { endWork(); items.push(plan); }
      }
      if (work) work.to = e.at || work.to;
    } else if (e.type === 'message') {
      workFor(e).steps.push({ key: e.seq, kind: 'message', text: d.text });
    } else if (e.type === 'tool_call') {
      const step = { key: e.seq, kind: 'tool', call: d, result: null };
      calls.set(d.id, step);
      workFor(e).steps.push(step);
    } else if (e.type === 'tool_result') {
      const step = calls.get(d.id);
      if (step) step.result = d;
      if (work) work.to = e.at || work.to;
    } else if (e.type === 'question') {
      endWork();
      openQuestion = { key: e.seq, kind: 'question', question: d.question, answer: null };
      items.push(openQuestion);
    } else if (e.type === 'answer') {
      if (openQuestion) openQuestion.answer = d.text;
      openQuestion = null;
    } else if (e.type === 'approval') {
      endWork();
      openApproval = { key: e.seq, kind: 'approval', approval: d, decision: null };
      items.push(openApproval);
    } else if (e.type === 'approval_done') {
      if (openApproval) openApproval.decision = d.decision;
      openApproval = null;
    } else if (e.type === 'result') {
      endWork();
      items.push({ key: e.seq, kind: 'result', text: d.text });
    } else if (e.type === 'status' && d.reason && ['stopped', 'failed', 'interrupted', 'expired'].includes(d.status)) {
      endWork();
      items.push({ key: e.seq, kind: 'note', status: d.status, text: d.reason });
    }
  }
  // Only the latest open question or approval can be answered, and only while waiting.
  const waiting = session?.status === 'waiting' ? session.waiting?.kind : null;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if ((item.kind === 'question' || item.kind === 'approval') && !item.answer && !item.decision) {
      item.current = waiting === item.kind;
      break;
    }
  }
  // While the agent works, the last work log is live; if the turn has none
  // yet (it just started, or an answer was just given), add an empty one.
  if (session?.status === 'running' || session?.status === 'queued') {
    const last = items[items.length - 1];
    if (last?.kind === 'work') last.live = true;
    else items.push({ key: 'work-live', kind: 'work', steps: [], live: true });
  }
  return items;
}

// ---------------------------------------------------------------- session

const Session = ({ sessionId, onChanged }) => {
  const [session, setSession] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const lastSeq = useRef(0);
  const bottom = useRef(null);

  const load = async (fresh = false) => {
    try {
      const after = fresh ? 0 : lastSeq.current;
      const data = await agentService.get(sessionId, after);
      const { events: added, ...info } = data;
      setSession(info);
      if (added.length) {
        lastSeq.current = added[added.length - 1].seq;
        setEvents((prev) => (fresh ? added : [...prev, ...added]));
      } else if (fresh) setEvents([]);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    lastSeq.current = 0;
    setSession(null);
    setEvents([]);
    load(true);
  }, [sessionId]);

  const active = session && ACTIVE.has(session.status);
  useEffect(() => {
    if (!session) return undefined;
    const timer = setInterval(() => load(), active ? 1000 : 5000);
    return () => clearInterval(timer);
  }, [sessionId, active, !!session]);

  const liveText = session?.live?.text || '';
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [events.length, liveText.length > 0]);

  const items = useMemo(() => buildTimeline(events, session), [events, session]);

  const changed = () => { load(); onChanged(); };
  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      changed();
      return true;
    } catch (err) {
      setError(err.message);
      return false;   // the input gives the text back
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-gray-400">
        {error ? <p role="alert">{error}</p> : <Loader2 size={20} className="animate-spin" />}
      </div>
    );
  }

  const canContinue = ['stopped', 'failed', 'interrupted', 'expired'].includes(session.status);
  const canInstruct = ['done', 'stopped', 'failed', 'interrupted', 'expired'].includes(session.status);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-gray-700/60 px-4 py-3 pl-14 lg:pl-4">
        <Bot size={18} className="shrink-0 text-gray-400" />
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-gray-100">{session.title}</h1>
        {session.schedule_id && <span className="shrink-0 text-xs text-gray-500">Scheduled run</span>}
        <button type="button" onClick={() => setScheduling(true)} title="Run this task at set times"
          className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-gray-300 hover:bg-white/[0.04]">
          <CalendarClock size={14} /> Schedule
        </button>
        <StatusPill status={session.status} />
      </div>

      {scheduling && (
        <ScheduleDialog initial={{ task: session.task }} onClose={() => setScheduling(false)} onSaved={() => {}} />
      )}
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6">
          {items.map((item) => {
            if (item.kind === 'plan') return <Plan key={item.key} plan={item.plan} />;
            if (item.kind === 'user') return <UserBubble key={item.key} label={item.label} text={item.text} picks={item.picks} />;
            if (item.kind === 'work') {
              return (
                <WorkLog key={item.key} steps={item.steps}
                  from={item.from} to={item.to} live={!!item.live}
                  reasoning={item.live ? session.live?.reasoning || '' : ''}
                  starting={item.live && session.status === 'queued'} />
              );
            }
            if (item.kind === 'question') return <QuestionCard key={item.key} {...item} sessionId={sessionId} onChanged={changed} />;
            if (item.kind === 'approval') return <AgentApprovalCard key={item.key} {...item} sessionId={sessionId} onChanged={changed} />;
            if (item.kind === 'result') return <Answer key={item.key} text={item.text} />;
            return <p key={item.key} className="text-center text-xs text-gray-500">{item.text}</p>;
          })}
          {active && liveText.trim() && <Answer text={liveText} streaming />}
          <div ref={bottom} />
        </div>
      </div>

      <div className="px-4 pb-4 pt-2">
        <div className="mx-auto w-full max-w-3xl space-y-2">
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          {session.status === 'waiting' && <p className="text-center text-sm text-amber-200">The agent is waiting for you above.</p>}
          {active && <p className="text-center text-xs text-gray-500">You can close this page; the agent keeps working.</p>}
          {(active || canInstruct) && (
            <AgentInput
              working={active}
              busy={busy}
              onStop={() => act(() => agentService.stop(sessionId))}
              allowEmpty={canContinue}
              emptyLabel="Continue"
              placeholder={session.status === 'done' ? 'Ask for more, e.g. "Now draft an email about it"' : 'Add an instruction, or continue'}
              onSend={(text, picks) => act(() => agentService.continue(sessionId, text || null, picks))}
            />
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * The Agent page: start a task (no session open) or follow one (`/agent/<id>`).
 *
 * @param {object} props
 * @param {string|null} props.sessionId
 * @param {(id: string) => void} props.onCreated  A task was started: open it.
 * @param {() => void} props.onChanged  Something changed (refresh the sidebar list).
 */
const AgentView = ({ sessionId, onCreated, onChanged }) => (
  <main className="flex h-screen min-w-0 flex-1 flex-col bg-chat-bg">
    {sessionId ? <Session sessionId={sessionId} onChanged={onChanged} /> : <NewTask onCreated={onCreated} />}
  </main>
);

export default AgentView;
