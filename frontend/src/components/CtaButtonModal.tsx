import { useState } from "react";
import { Sparkles, X } from "lucide-react";

interface CtaButtonModalProps {
  show: boolean;
  onClose: () => void;
  onInsert: (ctaLabel: string, ctaUrl: string, ctaBg: string, ctaText: string) => void;
  initialBg?: string;
}

export default function CtaButtonModal({
  show,
  onClose,
  onInsert,
  initialBg = "#B45309",
}: CtaButtonModalProps) {
  const [ctaLabel, setCtaLabel] = useState("Click Here");
  const [ctaUrl, setCtaUrl] = useState("https://");
  const [ctaBg, setCtaBg] = useState(initialBg);
  const [ctaText, setCtaText] = useState("#FFFFFF");

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop">
      <div className="bg-card w-full max-w-sm rounded-xl border border-border shadow-2xl p-5 space-y-4">
        <div className="flex justify-between items-center pb-2 border-b border-border">
          <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
            <Sparkles size={14} className="text-primary animate-pulse" />
            Add CTA Button
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-muted-foreground mb-1">
              Button Text
            </label>
            <input
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              placeholder="e.g. Schedule Call"
              className="input py-1.5"
            />
          </div>

          <div>
            <label className="block font-semibold text-muted-foreground mb-1">
              Button URL
            </label>
            <input
              value={ctaUrl}
              onChange={(e) => setCtaUrl(e.target.value)}
              placeholder="e.g. https://calendly.com/your-meeting"
              className="input py-1.5 font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-muted-foreground mb-1">
                Background Color
              </label>
              <div className="flex gap-2 items-center">
                <input
                  type="color"
                  value={ctaBg}
                  onChange={(e) => setCtaBg(e.target.value)}
                  className="h-7 w-7 rounded border border-border cursor-pointer shrink-0"
                />
                <input
                  value={ctaBg}
                  onChange={(e) => setCtaBg(e.target.value)}
                  className="input py-1 text-center font-mono text-[10px]"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-muted-foreground mb-1">
                Text Color
              </label>
              <div className="flex gap-2 items-center">
                <input
                  type="color"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  className="h-7 w-7 rounded border border-border cursor-pointer shrink-0"
                />
                <input
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  className="input py-1 text-center font-mono text-[10px]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex gap-2 justify-end pt-2 border-t border-border">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 border border-border text-foreground hover:bg-muted text-xs font-semibold rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onInsert(ctaLabel, ctaUrl, ctaBg, ctaText)}
            className="button-primary px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors"
          >
            Insert Button
          </button>
        </div>
      </div>
    </div>
  );
}
