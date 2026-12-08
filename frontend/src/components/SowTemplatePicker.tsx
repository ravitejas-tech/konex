import React from 'react';
import { Check } from 'lucide-react';
import { SOW_TEMPLATES } from '../lib/sowTemplates';

interface SowTemplatePickerProps {
  value: string;
  onChange: (id: string) => void;
}

/** Scope of Work templates as selectable cards, one of which is always chosen. */
const SowTemplatePicker: React.FC<SowTemplatePickerProps> = ({ value, onChange }) => (
  <div role="radiogroup" aria-label="Scope of Work template" className="space-y-2">
    {SOW_TEMPLATES.map((tpl) => {
      const selected = tpl.id === value;
      return (
        <button
          key={tpl.id}
          type="button"
          role="radio"
          aria-checked={selected}
          onClick={() => onChange(tpl.id)}
          className={`w-full text-left flex items-start gap-3 p-3.5 rounded-xl border transition-all active:scale-[0.99] ${
            selected
              ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
              : 'border-border bg-background hover:border-primary/50 hover:bg-muted/40'
          }`}
        >
          <span
            className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
              selected ? 'bg-primary border-primary text-primary-foreground' : 'border-muted-foreground/50'
            }`}
          >
            {selected && <Check size={10} strokeWidth={3} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-foreground capitalize">{tpl.name}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-medium">
                {tpl.category}
              </span>
            </span>
            <span className="block mt-0.5 text-xs text-muted-foreground leading-snug line-clamp-2">
              {tpl.description}
            </span>
          </span>
        </button>
      );
    })}
  </div>
);

export default SowTemplatePicker;
