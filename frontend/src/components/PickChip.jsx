import React, { useEffect, useState } from 'react';
import { Plug, Sparkles, Wrench, X } from 'lucide-react';
import { CONNECTOR, SKILL, loadPickable, pickable, pickLabel } from '../lib/mentions';

const iconFor = (key) => (key.startsWith(SKILL) ? Sparkles : key.startsWith(CONNECTOR) ? Plug : Wrench);

/**
 * An @ or / pick shown as a chip: in a text box (with ×, `onRemove`) or on a
 * sent message (small, `size="sm"`).
 */
export default function PickChip({ pickKey, onRemove, size = 'md' }) {
  // App and tool names come from the loaded lists; load them once if needed.
  const [, setLoaded] = useState(0);
  const needsNames = !pickKey.startsWith(SKILL) && !pickable().connectors;
  useEffect(() => {
    if (needsNames) loadPickable().then(() => setLoaded((n) => n + 1)).catch(() => {});
  }, [needsNames]);

  const Icon = iconFor(pickKey);
  const label = pickLabel(pickKey);
  if (size === 'sm') {
    return (
      <span title={label} className="flex items-center gap-1 rounded-full border border-gray-600/60 px-2 py-0.5 text-xs text-gray-300">
        <Icon size={12} className="shrink-0" />
        <span className="truncate max-w-[12rem]">{label}</span>
      </span>
    );
  }
  return (
    <div title={label}
      className="flex min-w-0 items-center gap-1.5 rounded-[20px] border border-gray-500/40 bg-gray-600/20 pl-2.5 pr-1.5 py-1.5 text-sm text-gray-200">
      <Icon size={14} className="shrink-0" />
      <span className="leading-none truncate max-w-[10rem]">{label}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} title="Remove"
          className="flex items-center justify-center w-5 h-5 rounded-md text-gray-400 hover:text-gray-100 hover:bg-gray-500/30 transition-colors">
          <X size={13} />
        </button>
      )}
    </div>
  );
}

/** The picks a message or task was sent with, as small chips (nothing when none). */
export function PickChips({ picks, className = 'flex flex-wrap justify-end gap-1.5' }) {
  const keys = (picks || []).filter((k) => typeof k === 'string' && /^(skill|connector|tool):/.test(k));
  if (!keys.length) return null;
  return <div className={className}>{keys.map((k) => <PickChip key={k} pickKey={k} size="sm" />)}</div>;
}
