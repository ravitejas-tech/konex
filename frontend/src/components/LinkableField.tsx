import { useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { applyLink, findLinkAt, removeLink, type InlineLinkRange } from '../lib/inlineLinks';

interface LinkableFieldProps {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  wrapperClassName?: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
}

interface LinkDraft {
  start: number;
  end: number;
  existing: InlineLinkRange | null;
}

/**
 * Text input/textarea with a small "Add / Edit Link" control.
 * Links are stored inline as [Link Text](url) tokens (see lib/inlineLinks).
 */
export default function LinkableField({
  value,
  onChange,
  className = '',
  wrapperClassName = '',
  placeholder,
  multiline = false,
  rows = 3,
}: LinkableFieldProps) {
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<LinkDraft | null>(null);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const openEditor = () => {
    const el = fieldRef.current;
    const selStart = el?.selectionStart ?? value.length;
    const selEnd = el?.selectionEnd ?? selStart;
    const existing = findLinkAt(value, selStart, selEnd);
    if (existing) {
      setDraft({ start: existing.start, end: existing.end, existing });
      setLinkText(existing.text);
      setLinkUrl(existing.url);
    } else {
      setDraft({ start: selStart, end: selEnd, existing: null });
      setLinkText(value.slice(selStart, selEnd));
      setLinkUrl('');
    }
  };

  const closeEditor = () => setDraft(null);

  const saveLink = () => {
    if (!draft || !linkText.trim() || !linkUrl.trim()) return;
    onChange(applyLink(value, draft.start, draft.end, linkText, linkUrl));
    closeEditor();
  };

  const unlink = () => {
    if (!draft?.existing) return;
    onChange(removeLink(value, draft.existing));
    closeEditor();
  };

  const handlePanelKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveLink();
    } else if (e.key === 'Escape') {
      closeEditor();
    }
  };

  const fieldProps = {
    ref: fieldRef,
    value,
    placeholder,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    className: `${className} pr-8`,
  };

  return (
    <div className={wrapperClassName}>
      <div className="relative">
        {multiline ? <textarea rows={rows} {...fieldProps} /> : <input type="text" {...fieldProps} />}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (draft ? closeEditor() : openEditor())}
          className={`absolute right-1.5 top-1.5 p-1 rounded-md ${
            draft ? 'bg-orange-500/30 text-orange-300' : 'text-stone-500 hover:text-orange-400 hover:bg-orange-500/10'
          }`}
          title="Select text, then Add / Edit Link"
        >
          <Link2 size={12} />
        </button>
      </div>

      {draft && (
        <div className="mt-1.5 p-2 bg-[#18181B] border border-stone-800 rounded-lg space-y-1.5" onKeyDown={handlePanelKey}>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[10px] text-stone-400 mb-0.5">Link Text</label>
              <input
                type="text"
                autoFocus={!linkText}
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                className="w-full bg-[#1F1F23] border border-stone-700 rounded p-1 text-[11px] text-stone-100 focus:outline-none focus:border-orange-500"
                placeholder="builder.thob.studio"
              />
            </div>
            <div>
              <label className="block text-[10px] text-stone-400 mb-0.5">URL</label>
              <input
                type="text"
                autoFocus={!!linkText}
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                className="w-full bg-[#1F1F23] border border-stone-700 rounded p-1 text-[11px] text-stone-100 focus:outline-none focus:border-orange-500"
                placeholder="https://builder.thob.studio/"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-1.5">
            {draft.existing && (
              <button
                type="button"
                onClick={unlink}
                className="px-2 py-0.5 text-[10px] font-semibold text-stone-400 hover:text-red-400 rounded"
              >
                Remove Link
              </button>
            )}
            <button
              type="button"
              onClick={closeEditor}
              className="px-2 py-0.5 text-[10px] font-semibold text-stone-400 hover:text-stone-200 rounded"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveLink}
              disabled={!linkText.trim() || !linkUrl.trim()}
              className="px-2.5 py-0.5 text-[10px] font-semibold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 rounded-lg disabled:opacity-40"
            >
              Save Link
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
