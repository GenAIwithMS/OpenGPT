import React, { useState, useRef, useEffect } from "react";
import {
  ArrowUp,
  Square,
  Paperclip,
  Loader2,
  Plus,
  Globe,
  PenLine,
  BookOpen,
  X,
  Check,
  Plug,
  Wrench,
  Sparkles,
} from "lucide-react";
import MentionMenu from "./MentionMenu";
import { activeTrigger, loadPickable, menuItems, pickable, pickLabel, SKILL, CONNECTOR } from "../lib/mentions";
import AttachmentCard from "./AttachmentCard";
import { SEND_HINT } from "../lib/preferences";
import { PromptInput, PromptInputTextarea, PromptInputActions, PromptInputAction } from "./ui/prompt-input";
import ModelPicker from "./ModelPicker";

/**
 * The chat message box: text, attachments, the + menu (attach a file, web
 * search, blogs, deep research), the model menu and Send / Stop. Enter sends,
 * Shift+Enter adds a line; files can also be dropped on it. Typing @ picks a
 * connected app or one of its tools, / picks a skill (see lib/mentions); the
 * picks are sent in the tools list.
 *
 * @param {object} props
 * @param {(text: string, tools: string[], attachments: object[]) => (void|Promise)} props.onSendMessage
 *   Send the text with the tools picked in the + menu (e.g. `['search']`) and the
 *   @ and / picks (e.g. `['skill:pdf', 'connector:<id>']`).
 * @param {(file: File) => void} props.onAddAttachment  A file was picked or dropped.
 * @param {(id: string) => void} props.onRemoveAttachment
 * @param {() => void} props.onStop  Stop the reply being written.
 * @param {boolean} props.disabled  A reply is being written (Send turns into Stop).
 * @param {object[]} [props.pendingAttachments]  Files waiting to be sent with the next message.
 * @param {boolean} [props.uploadingAttachment]
 * @param {string} [props.placeholder]  Text shown in the empty box.
 */
const MessageInput = ({
  onSendMessage,
  onAddAttachment,
  onRemoveAttachment,
  onStop,
  disabled,
  pendingAttachments = [],
  uploadingAttachment = false,
  placeholder = "Send a message...",
}) => {
  const [message, setMessage] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selectedTools, setSelectedTools] = useState([]);
  const fileInputRef = useRef(null);
  const plusButtonRef = useRef(null);
  const menuRef = useRef(null);
  const menuItemsRef = useRef([]);
  // @ and / picks: keys like "skill:pdf" (lib/mentions).
  const [picks, setPicks] = useState([]);
  const [mention, setMention] = useState(null);       // {trigger, query, start, caret} while typing one
  const [mentionIndex, setMentionIndex] = useState(0);
  const [pickData, setPickData] = useState(pickable());
  const [pickLoading, setPickLoading] = useState(false);
  const textareaEl = useRef(null);

  const inputDisabled = uploadingAttachment;
  const showStop = disabled && !uploadingAttachment;

  const menuActions = [
    {
      key: "upload",
      label: "Upload Document",
      icon: Paperclip,
      onClick: () => fileInputRef.current?.click(),
      active: false,
    },
    {
      key: "search",
      label: "Search",
      icon: Globe,
      onClick: () => handleToolSelect("search"),
      active: selectedTools.includes("search"),
    },
    {
      key: "blogs",
      label: "Blog",
      icon: PenLine,
      onClick: () => handleToolSelect("blogs"),
      active: selectedTools.includes("blogs"),
    },
    {
      key: "deep_research",
      label: "Deep Research",
      icon: BookOpen,
      onClick: () => handleToolSelect("deep_research"),
      active: selectedTools.includes("deep_research"),
    },
  ];

  const closeMenu = () => {
    setShowPlusMenu(false);
    setActiveIndex(-1);
  };

  // Close Plus menu when clicking outside
  useEffect(() => {
    if (!showPlusMenu) return;

    const handlePointerDown = (event) => {
      if (
        !menuRef.current?.contains(event.target) &&
        !plusButtonRef.current?.contains(event.target)
      ) {
        closeMenu();
      }
    };

    const handleKey = (event) => {
      if (event.key === "Escape") {
        closeMenu();
        plusButtonRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [showPlusMenu]);

  const openMenu = () => {
    setShowPlusMenu(true);
    setActiveIndex(-1);
  };

  const handlePlusClick = () => {
    if (showPlusMenu) {
      closeMenu();
    } else {
      openMenu();
    }
  };

  const handleSubmit = () => {
    if (message.trim() && !disabled) {
      const sentText = message;
      const sentTools = selectedTools;
      const sentPicks = picks;
      const result = onSendMessage(sentText, [...sentTools, ...sentPicks], pendingAttachments);
      setMessage("");
      setSelectedTools([]);
      setPicks([]);
      setMention(null);
      // Not sent (e.g. the upload failed): give the prompt back for a retry,
      // unless the user already started typing something new.
      Promise.resolve(result).then((sent) => {
        if (sent === false) {
          setMessage((current) => current || sentText);
          setSelectedTools((current) => (current.length ? current : sentTools));
          setPicks((current) => (current.length ? current : sentPicks));
        }
      });
    }
  };

  // ---- @ and / menu

  const items = mention ? menuItems(mention.trigger, mention.query, pickData, picks) : [];

  // Called on every caret move and edit: open, narrow or close the menu.
  const handleSelect = (e) => {
    const el = e.target;
    textareaEl.current = el;
    const found = el.selectionStart === el.selectionEnd ? activeTrigger(el.value, el.selectionStart) : null;
    if (!found) {
      setMention(null);
      return;
    }
    const opening = !mention || mention.trigger !== found.trigger || mention.start !== found.start;
    setMention({ ...found, caret: el.selectionStart });
    if (opening) {
      setMentionIndex(0);
      setPickLoading(true);
      loadPickable({ force: true })
        .then((data) => setPickData({ ...data }))
        .finally(() => setPickLoading(false));
    } else if (mention.query !== found.query) {
      setMentionIndex(0);
    }
  };

  const pick = (item) => {
    if (!item || item.kind === "note" || item.disabled || !mention) return;
    // Take the typed "@que" out of the text; the pick shows as a chip.
    const rest = message.slice(0, mention.start) + message.slice(mention.caret);
    setMessage(rest);
    setPicks((current) => {
      let next = current.filter((k) => k !== item.key);
      // Picking a whole app replaces picks of its single tools.
      if (item.kind === "connector") {
        const id = item.key.slice(CONNECTOR.length);
        next = next.filter((k) => !k.startsWith(`tool:${id}:`));
      }
      return [...next, item.key];
    });
    setMention(null);
    const caret = mention.start;
    requestAnimationFrame(() => {
      const el = textareaEl.current;
      if (el) {
        el.focus();
        el.setSelectionRange(caret, caret);
      }
    });
  };

  const handleTextKeyDown = (e) => {
    if (!mention) return;
    const choosable = items.filter((i) => i.kind !== "note");
    if (e.key === "Escape") {
      e.preventDefault();
      setMention(null);
    } else if (e.key === "ArrowDown" && choosable.length) {
      e.preventDefault();
      setMentionIndex((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp" && choosable.length) {
      e.preventDefault();
      setMentionIndex((i) => (i - 1 + items.length) % items.length);
    } else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.nativeEvent?.isComposing && choosable.length) {
      e.preventDefault();
      pick(items[mentionIndex] || choosable[0]);
    }
  };

  const removePick = (key) => setPicks((current) => current.filter((k) => k !== key));

  // The partial answer stays in the chat, so the prompt isn't put back.
  const handleStop = () => {
    onStop?.();
  };

  // Search, Blog and Deep Research each route the message to a different
  // pipeline on the backend, so only one can be active at a time. Picking a
  // tool replaces the current one; picking the active tool turns it off.
  const handleToolSelect = (tool) => {
    setSelectedTools(selectedTools.includes(tool) ? [] : [tool]);
    closeMenu();
  };

  const handleRemoveTool = (tool) => {
    setSelectedTools(selectedTools.filter((t) => t !== tool));
  };

  const handleFileSelect = (file) => {
    const name = file?.name || "";
    const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
    const supported = [".pdf", ".md", ".txt"];
    if (file && (file.type === "application/pdf" || supported.includes(ext))) {
      // Hold the file as a pending attachment (a chip above the input). It is only
      // uploaded when the message is actually sent, together with the prompt.
      onAddAttachment(file);
    } else {
      alert("Please upload a PDF, Markdown (.md), or text (.txt) file");
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    const docFile = files.find((file) => {
      const ext = (file.name || "").slice(file.name.lastIndexOf(".")).toLowerCase();
      return [".pdf", ".md", ".txt"].includes(ext);
    });

    if (docFile) {
      handleFileSelect(docFile);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleMenuKeyDown = (e) => {
    const count = menuActions.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % count);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + count) % count);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(count - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      if (activeIndex >= 0 && activeIndex < count) {
        e.preventDefault();
        menuActions[activeIndex].onClick();
      }
    } else if (e.key === "Tab") {
      // Let focus leave naturally but close the menu
      closeMenu();
    }
  };

  useEffect(() => {
    if (showPlusMenu && activeIndex >= 0) {
      menuItemsRef.current[activeIndex]?.focus();
    }
  }, [activeIndex, showPlusMenu]);

  return (
    <div>
      <PromptInput
        value={message}
        onValueChange={setMessage}
        onSubmit={handleSubmit}
        disabled={inputDisabled}
        maxHeight={200}
        className={`max-w-3xl mx-auto ${isDragging ? "ring-2 ring-blue-500" : ""}`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        {mention && (
          <MentionMenu
            trigger={mention.trigger}
            items={items}
            activeIndex={mentionIndex}
            loading={pickLoading}
            onPick={pick}
            onHover={setMentionIndex}
          />
        )}

        {/* Pending attachment previews — shown before sending */}
        {pendingAttachments.length > 0 && (
          <div className="flex flex-wrap gap-2.5 mx-1 mt-1.5 mb-1">
            {pendingAttachments.map((att) => (
              <AttachmentCard
                key={att.id}
                attachment={att}
                onRemove={() => onRemoveAttachment(att.id)}
              />
            ))}
          </div>
        )}

        <PromptInputTextarea
          aria-label="Message"
          placeholder={isDragging ? "Drop document here..." : placeholder}
          disabled={inputDisabled}
          onSelect={handleSelect}
          onKeyDown={handleTextKeyDown}
          onBlur={() => setMention(null)}
          aria-autocomplete="list"
          aria-expanded={!!mention}
          aria-controls={mention ? "mention-menu" : undefined}
          aria-activedescendant={mention && items[mentionIndex]?.kind !== "note" ? `mention-${mentionIndex}` : undefined}
        />

        <PromptInputActions className="flex items-center justify-between gap-2 px-1 pb-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {/* Plus Menu (Attachments / Tools) */}
            <div className="relative">
              <PromptInputAction tooltip="Add">
                <button
                  ref={plusButtonRef}
                  type="button"
                  onClick={handlePlusClick}
                  aria-haspopup="menu"
                  aria-expanded={showPlusMenu}
                  aria-label="Add attachment or tool"
                  className={[
                    "relative after:absolute after:-inset-1 after:content-[''] [@media(hover:hover)]:after:hidden flex-shrink-0 flex items-center justify-center w-9 h-9 rounded-full text-gray-400",
                    "transition-colors duration-150 ease-out",
                    "hover:text-gray-100 hover:bg-gray-700",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
                    "active:scale-90",
                    showPlusMenu ? "bg-gray-700 text-gray-100 rotate-45" : "",
                  ].join(" ")}
                  title="Add"
                >
                  <Plus size={20} strokeWidth={2.25} />
                </button>
              </PromptInputAction>

              {showPlusMenu && (
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label="Add"
                  onKeyDown={handleMenuKeyDown}
                  className="absolute bottom-full left-0 mb-3 w-48 origin-bottom-left rounded-xl bg-[#2a2b32] border border-gray-700/80 shadow-2xl shadow-black/40 p-1 z-50 animate-menu-in"
                  style={{ transformOrigin: "bottom left" }}
                >
                  {menuActions.map((action, index) => {
                    const Icon = action.icon;
                    const isActive = index === activeIndex;
                    return (
                      <React.Fragment key={action.key}>
                        {index === 1 && (
                          <div role="separator" className="my-1 mx-2 border-t border-gray-700/80" />
                        )}
                        <button
                          ref={(el) => (menuItemsRef.current[index] = el)}
                          role="menuitem"
                          type="button"
                          onClick={action.onClick}
                          onMouseEnter={() => setActiveIndex(index)}
                          onFocus={() => setActiveIndex(index)}
                          tabIndex={isActive ? 0 : -1}
                          className={[
                            "group w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left",
                            "transition-colors duration-100",
                            isActive ? "bg-gray-700/70" : "bg-transparent",
                          ].join(" ")}
                        >
                          <Icon
                            size={16}
                            strokeWidth={2}
                            className={[
                              "flex-shrink-0 transition-colors duration-100",
                              isActive || action.active ? "text-gray-100" : "text-gray-400",
                            ].join(" ")}
                          />
                          <span className="text-sm text-gray-100 truncate">
                            {action.label}
                          </span>
                          {action.active && (
                            <span className="ml-auto flex-shrink-0 text-blue-400">
                              <Check size={15} />
                            </span>
                          )}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Tools Chips */}
            {selectedTools.map((tool) => {
              const action = menuActions.find((a) => a.key === tool);
              if (!action) return null;
              const Icon = action.icon;
              return (
                <div
                  key={tool}
                  className="flex items-center gap-1.5 rounded-[20px] border border-blue-400/30 bg-blue-500/10 pl-2.5 pr-1.5 py-1.5 text-sm text-blue-300"
                >
                  <Icon size={15} className="shrink-0" />
                  <span className="leading-none">{action.label}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTool(tool)}
                    aria-label={`Remove ${action.label}`}
                    title="Remove tool"
                    className="flex items-center justify-center w-5 h-5 rounded-md text-blue-300/70 hover:text-blue-100 hover:bg-blue-400/20 transition-colors"
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
            {/* @ and / picks */}
            {picks.map((key) => {
              const Icon = key.startsWith(SKILL) ? Sparkles : key.startsWith(CONNECTOR) ? Plug : Wrench;
              const label = pickLabel(key);
              return (
                <div
                  key={key}
                  title={label}
                  className="flex min-w-0 items-center gap-1.5 rounded-[20px] border border-gray-500/40 bg-gray-600/20 pl-2.5 pr-1.5 py-1.5 text-sm text-gray-200"
                >
                  <Icon size={14} className="shrink-0" />
                  <span className="leading-none truncate max-w-[10rem]">{label}</span>
                  <button
                    type="button"
                    onClick={() => removePick(key)}
                    aria-label={`Remove ${label}`}
                    title="Remove"
                    className="flex items-center justify-center w-5 h-5 rounded-md text-gray-400 hover:text-gray-100 hover:bg-gray-500/30 transition-colors"
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Model menu, then Send / Stop — same as the Code page */}
          <div className="flex shrink-0 items-center gap-2">
          <ModelPicker page="chat" />
          <PromptInputAction tooltip={showStop ? "Stop generating" : "Send message"}>
            <button
              type="button"
              onClick={showStop ? handleStop : handleSubmit}
              disabled={!showStop && (!message.trim() || disabled)}
              title={showStop ? "Stop generating" : "Send message"}
              aria-label={showStop ? "Stop generating" : "Send message"}
              className="relative after:absolute after:-inset-1.5 after:content-[''] [@media(hover:hover)]:after:hidden flex h-8 w-8 items-center justify-center rounded-full bg-white text-gray-900 transition-colors hover:bg-gray-200 disabled:cursor-not-allowed disabled:bg-gray-500 disabled:text-gray-800"
            >
              {showStop ? <Square size={13} fill="currentColor" /> : <ArrowUp size={16} />}
            </button>
          </PromptInputAction>
          </div>
        </PromptInputActions>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.md,.txt"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFileSelect(file);
            e.target.value = "";
          }}
          className="hidden"
        />
      </PromptInput>

      <div className="mt-1 text-xs text-center text-gray-400">
        {isDragging ? (
          <span className="text-blue-400">Drop your document here</span>
        ) : (
          <span>
            {SEND_HINT}
            <span className="hidden sm:inline"> • @ for apps and tools, / for skills</span>
            {/* Dropping files is a desktop gesture: keep the mobile hint to one line */}
            <span className="hidden sm:inline"> • Drag & drop documents (PDF, MD, TXT) to upload</span>
          </span>
        )}
      </div>
    </div>
  );
};

export default MessageInput;
