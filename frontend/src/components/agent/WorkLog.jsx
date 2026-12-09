import React, { useState } from 'react';
import {
  BookOpen, Brain, Calculator, CheckCircle2, ChevronRight, Circle, CloudSun, Globe, History,
  LineChart, Loader2, Plug, Sparkles, Wrench, X,
} from 'lucide-react';

/**
 * The agent's work for one turn, shown like chat's thinking row: the plan,
 * short notes and each tool call. While the agent works it is open and its
 * header says what is happening now; when the turn is over it folds into one
 * line ("Searched the web 7 times · 42s") that opens on click.
 */

// ---------------------------------------------------------------- describing a tool call

const ARG_KEYS = ['query', 'q', 'search', 'url', 'location', 'city', 'expression', 'symbol', 'ticker',
  'name', 'title', 'repo', 'path', 'text'];

const clip = (text, max = 80) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The argument that says most about a call (a query, a place, a symbol), or ''. */
export function mainArg(args) {
  if (!args || typeof args !== 'object') return '';
  for (const key of ARG_KEYS) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return clip(value.trim());
    if (typeof value === 'number') return String(value);
  }
  const first = Object.values(args).find((v) => typeof v === 'string' && v.trim() && v.length <= 120);
  return first ? clip(first.trim()) : '';
}

const MEMORY = new Set(['Remember', 'Update_memory', 'Forget']);
const humanize = (name) => name.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** {icon, done, running, kind}: how a call reads in the log. */
export function describe(call) {
  const name = call.name || '';
  const arg = mainArg(call.args);
  const quoted = arg ? ` "${arg}"` : '';
  if (name === 'Search') return { icon: Globe, kind: 'search', done: `Searched${quoted}`, running: `Searching${quoted}` };
  if (name === 'Weather') return { icon: CloudSun, kind: 'tool', done: `Checked the weather${arg ? ` in ${arg}` : ''}`, running: `Checking the weather${arg ? ` in ${arg}` : ''}` };
  if (name === 'Calculator') return { icon: Calculator, kind: 'tool', done: `Calculated ${arg}`.trim(), running: 'Calculating' };
  if (name === 'Stock_price') return { icon: LineChart, kind: 'tool', done: `Looked up ${arg || 'a stock'}`, running: `Looking up ${arg || 'a stock'}` };
  if (name === 'Knowledge') return { icon: BookOpen, kind: 'tool', done: `Searched your knowledge base${quoted}`, running: `Searching your knowledge base${quoted}` };
  if (name === 'Skill') return { icon: Sparkles, kind: 'tool', done: `Read the ${arg || ''} skill`.replace('  ', ' '), running: 'Reading a skill' };
  if (MEMORY.has(name)) return { icon: Brain, kind: 'tool', done: 'Updated memory', running: 'Updating memory' };
  if (name === 'Chat_history') return { icon: History, kind: 'tool', done: `Searched past chats${quoted}`, running: `Searching past chats${quoted}` };
  if (name.includes('__')) {
    const [server, tool] = name.split('__', 2);
    const label = `${humanize(server)}: ${humanize(tool).toLowerCase()}`;
    return { icon: Plug, kind: 'tool', done: label, running: label, detail: arg };
  }
  return { icon: Wrench, kind: 'tool', done: call.label || humanize(name), running: call.label || humanize(name), detail: arg };
}

// ---------------------------------------------------------------- the folded line

const duration = (from, to) => {
  const ms = new Date(to) - new Date(from);
  if (!Number.isFinite(ms) || ms < 1000) return '';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** "Searched the web 7 times, used 2 tools · 42s" */
export function summarize(steps, from, to) {
  const tools = steps.filter((s) => s.kind === 'tool');
  const searches = tools.filter((s) => s.call.name === 'Search').length;
  const others = tools.length - searches;
  const failed = tools.filter((s) => s.result?.error).length;
  const parts = [];
  if (searches) parts.push(searches === 1 ? 'Searched the web' : `Searched the web ${searches} times`);
  if (others) parts.push(`used ${others} tool${others === 1 ? '' : 's'}`);
  if (failed) parts.push(`${failed} failed`);
  let text = parts.join(', ') || 'Worked on it';
  text = text.charAt(0).toUpperCase() + text.slice(1);
  const took = duration(from, to);
  return took ? `${text} · ${took}` : text;
}

// ---------------------------------------------------------------- pieces

const pretty = (value) => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
};

const Args = ({ args }) => {
  const entries = Object.entries(args || {});
  if (!entries.length) return null;
  return (
    <dl className="space-y-0.5 text-xs">
      {entries.map(([key, value]) => (
        <div key={key} className="flex gap-2">
          <dt className="shrink-0 text-gray-500">{key}</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words text-gray-300">
            {typeof value === 'object' ? pretty(value) : String(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const ToolRow = ({ call, result }) => {
  const [open, setOpen] = useState(false);
  const info = describe(call);
  const running = !result;
  const Icon = info.icon;
  return (
    <li className="relative">
      <span className="absolute -left-[1.4rem] top-1 flex h-4 w-4 items-center justify-center rounded-full bg-chat-bg">
        {running ? <Loader2 size={13} className="animate-spin text-gray-400" />
          : result.error ? <X size={13} className="text-red-300" /> : <Icon size={13} className="text-gray-400" />}
      </span>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="group flex w-full min-w-0 items-center gap-1.5 text-left text-sm">
        <span className={`min-w-0 truncate ${running ? 'thinking-shimmer' : result.error ? 'text-red-200' : 'text-gray-300 group-hover:text-gray-100'}`}>
          {running ? info.running : info.done}
        </span>
        {info.detail && <span className="min-w-0 truncate text-xs text-gray-500">{info.detail}</span>}
        <ChevronRight size={13} className={`shrink-0 text-gray-600 transition-transform group-hover:text-gray-400 ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="mt-1.5 space-y-2 rounded-lg bg-black/25 p-2.5">
          <Args args={call.args} />
          {result && (
            <pre className="thin-scroll max-h-60 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-gray-400">
              {result.text}
            </pre>
          )}
        </div>
      )}
    </li>
  );
};

const PlanList = ({ plan }) => (
  <li className="relative">
    <span className="absolute -left-[1.4rem] top-1 flex h-4 w-4 items-center justify-center rounded-full bg-chat-bg">
      <CheckCircle2 size={13} className="text-gray-400" />
    </span>
    <p className="text-sm text-gray-300">Plan</p>
    <ol className="mt-1 space-y-1">
      {plan.steps.map((step, i) => (
        <li key={i} className="flex items-start gap-2 text-sm">
          {i < plan.completed
            ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-green-300/80" />
            : <Circle size={14} className="mt-0.5 shrink-0 text-gray-600" />}
          <span className={i < plan.completed ? 'text-gray-500 line-through decoration-gray-600' : 'text-gray-200'}>{step}</span>
        </li>
      ))}
    </ol>
  </li>
);

// ---------------------------------------------------------------- the log

/**
 * @param {object} props
 * @param {object|null} props.plan  {steps, completed} for this turn, if any.
 * @param {object[]} props.steps  [{kind: 'tool', call, result} | {kind: 'message', text}]
 * @param {string} props.from  Time of the first event (ISO).
 * @param {string} props.to  Time of the last event (ISO).
 * @param {boolean} props.live  The agent is working on this turn now.
 * @param {string} [props.reasoning]  The model's thinking so far (live only).
 * @param {boolean} [props.starting]  Queued: the run hasn't started yet.
 */
export default function WorkLog({ plan, steps, from, to, live, reasoning = '', starting = false }) {
  const [choice, setChoice] = useState(null);   // null: open while live, folded after
  const open = choice ?? live;
  const runningCall = [...steps].reverse().find((s) => s.kind === 'tool' && !s.result);
  const thinkingTail = reasoning.replace(/\s+/g, ' ').slice(-200);

  let header;
  if (live) {
    header = starting ? 'Waiting to start…' : runningCall ? `${describe(runningCall.call).running}…` : 'Thinking…';
  } else {
    header = summarize(steps, from, to);
  }

  return (
    <div className="text-sm">
      <button type="button" onClick={() => setChoice(!open)} aria-expanded={open}
        className="group flex w-full max-w-full items-center gap-1.5 text-left">
        <span className={`shrink-0 font-medium ${live ? 'thinking-shimmer' : 'text-gray-400 group-hover:text-gray-200'}`}>{header}</span>
        <ChevronRight size={14} className={`shrink-0 text-gray-500 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
        {live && !open && thinkingTail && (
          <span className="thinking-tail flex min-w-0 justify-end overflow-hidden whitespace-nowrap text-xs text-gray-500">{thinkingTail}</span>
        )}
      </button>

      {open && (
        <ul className="ml-2 mt-2 space-y-2.5 border-l border-gray-700/80 pl-5">
          {plan && <PlanList plan={plan} />}
          {steps.map((step) => (step.kind === 'tool'
            ? <ToolRow key={step.key} call={step.call} result={step.result} />
            : (
              <li key={step.key} className="relative text-sm text-gray-400">
                <span className="absolute -left-[1.4rem] top-2 h-1.5 w-1.5 translate-x-[0.3rem] rounded-full bg-gray-600" />
                <span className="whitespace-pre-wrap break-words">{step.text}</span>
              </li>
            )))}
          {live && reasoning.trim() && (
            <li className="relative">
              <span className="absolute -left-[1.4rem] top-1 flex h-4 w-4 items-center justify-center rounded-full bg-chat-bg">
                <Brain size={13} className="text-gray-500" />
              </span>
              <p className="thin-scroll max-h-32 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-gray-500">{reasoning}</p>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
