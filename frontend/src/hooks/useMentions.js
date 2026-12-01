import { useRef, useState } from 'react';
import { activeTrigger, loadPickable, menuItems, pickable, CONNECTOR } from '../lib/mentions';

/**
 * The @ and / menu for a text box (the chat's message box, the Agent page's
 * input). Typing @ or / at the start or after a space opens it; picking takes
 * the typed "@que" out of the text and adds a pick (see lib/mentions).
 *
 * Spread `textareaProps` on the textarea and render `<MentionMenu {...menuProps} />`
 * when `menuProps` is set.
 *
 * @param {string} text  The box's text.
 * @param {(text: string) => void} setText
 */
export default function useMentions(text, setText) {
  const [picks, setPicks] = useState([]);
  const [mention, setMention] = useState(null); // {trigger, query, start, caret} while typing one
  const [index, setIndex] = useState(0);
  const [data, setData] = useState(pickable());
  const [loading, setLoading] = useState(false);
  const textareaEl = useRef(null);

  const items = mention ? menuItems(mention.trigger, mention.query, data, picks) : [];

  // Every caret move and edit: open, narrow or close the menu.
  const onSelect = (e) => {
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
      setIndex(0);
      setLoading(true);
      loadPickable({ force: true })
        .then((loaded) => setData({ ...loaded }))
        .finally(() => setLoading(false));
    } else if (mention.query !== found.query) {
      setIndex(0);
    }
  };

  const pick = (item) => {
    if (!item || item.kind === 'note' || item.disabled || !mention) return;
    setText(text.slice(0, mention.start) + text.slice(mention.caret));
    setPicks((current) => {
      let next = current.filter((k) => k !== item.key);
      // Picking a whole app replaces picks of its single tools.
      if (item.kind === 'connector') {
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

  // Runs before the box's own keys: an open menu takes arrows, Enter, Tab and Esc.
  const onKeyDown = (e) => {
    if (!mention) return;
    const choosable = items.filter((i) => i.kind !== 'note');
    if (e.key === 'Escape') {
      e.preventDefault();
      setMention(null);
    } else if (e.key === 'ArrowDown' && choosable.length) {
      e.preventDefault();
      setIndex((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp' && choosable.length) {
      e.preventDefault();
      setIndex((i) => (i - 1 + items.length) % items.length);
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.nativeEvent?.isComposing) {
      if (choosable.length) {
        e.preventDefault();
        pick(items[index] || choosable[0]);
      } else if (loading) {
        e.preventDefault(); // the list is still loading: don't send "/que" as a message
      }
    }
  };

  return {
    picks,
    setPicks,
    removePick: (key) => setPicks((current) => current.filter((k) => k !== key)),
    close: () => setMention(null),
    textareaProps: {
      onSelect,
      onKeyDown,
      onBlur: () => setMention(null),
      'aria-autocomplete': 'list',
      'aria-expanded': !!mention,
      'aria-controls': mention ? 'mention-menu' : undefined,
      'aria-activedescendant': mention && items[index] && items[index].kind !== 'note' ? `mention-${index}` : undefined,
    },
    menuProps: mention
      ? { trigger: mention.trigger, items, activeIndex: index, loading, onPick: pick, onHover: setIndex }
      : null,
  };
}
