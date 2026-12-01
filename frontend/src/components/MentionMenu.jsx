import React, { useEffect, useRef } from "react";
import { Plug, Wrench, Sparkles, Loader2 } from "lucide-react";

const ICONS = { connector: Plug, tool: Wrench, skill: Sparkles };

/**
 * The list that opens above the message box for @ (connected apps and their
 * tools) and / (skills). Keys are handled by the message box; this only
 * shows the items and reports clicks.
 *
 * @param {object} props
 * @param {'@'|'/'} props.trigger
 * @param {object[]} props.items  From `menuItems` in lib/mentions.
 * @param {number} props.activeIndex
 * @param {boolean} props.loading
 * @param {(item: object) => void} props.onPick
 * @param {(index: number) => void} props.onHover
 */
export default function MentionMenu({ trigger, items, activeIndex, loading, onPick, onHover }) {
  const listRef = useRef(null);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const title = trigger === "/" ? "Skills" : "Connected apps and tools";
  // Still loading and nothing to pick yet: show "Loading…", not "No skills turned on".
  const waiting = loading && items.every((item) => item.kind === "note");
  const shown = waiting ? [] : items;
  let lastGroup = null;

  return (
    <div
      className="absolute bottom-full left-0 right-0 mb-2 rounded-xl bg-[#2a2b32] border border-gray-700/80 shadow-2xl shadow-black/40 p-1 z-50 animate-menu-in"
      onMouseDown={(e) => e.preventDefault() /* keep the caret in the box */}
    >
      <div className="flex items-center justify-between px-2.5 pt-1.5 pb-1 text-xs text-gray-400">
        <span>{title}</span>
        <span className="hidden sm:inline">↑↓ to move, Enter to pick, Esc to close</span>
      </div>
      <div ref={listRef} role="listbox" id="mention-menu" aria-label={title} className="max-h-72 overflow-y-auto">
        {waiting && (
          <div className="flex items-center gap-2 px-2.5 py-2 text-sm text-gray-400">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        )}
        {shown.map((item, index) => {
          if (item.kind === "note") {
            return <div key="note" className="px-2.5 py-2 text-sm text-gray-400">{item.label}</div>;
          }
          const Icon = ICONS[item.kind];
          const header = trigger === "@" && item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          const active = index === activeIndex;
          return (
            <React.Fragment key={item.key}>
              {header && index > 0 && <div role="separator" className="my-1 mx-2 border-t border-gray-700/80" />}
              <button
                type="button"
                role="option"
                id={`mention-${index}`}
                data-index={index}
                aria-selected={active}
                aria-disabled={item.disabled || undefined}
                disabled={item.disabled}
                onClick={() => onPick(item)}
                onMouseEnter={() => onHover(index)}
                className={[
                  "w-full flex items-center gap-2.5 py-1.5 rounded-lg text-left transition-colors duration-100",
                  item.kind === "tool" ? "pl-8 pr-2.5" : "px-2.5",
                  active ? "bg-gray-700/70" : "bg-transparent",
                  item.disabled ? "opacity-50 cursor-not-allowed" : "",
                ].join(" ")}
              >
                <Icon size={15} className={active ? "text-gray-100 shrink-0" : "text-gray-400 shrink-0"} />
                <span className="text-sm text-gray-100 truncate shrink-0 max-w-[45%]">{item.label}</span>
                {item.detail && <span className="text-xs text-gray-400 truncate">{item.detail}</span>}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
