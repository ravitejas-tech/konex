import { Info } from "lucide-react";

interface EmailEditorHelpBoxProps {
  onInsert: (tag: string) => void;
}

const PLACEHOLDERS = [
  "name",
  "email",
  "company",
  "title",
  "city",
  "state",
  "country",
  "industry",
  "website",
  "category",
  "sender_name",
  "sender_email",
];

export default function EmailEditorHelpBox({ onInsert }: EmailEditorHelpBoxProps) {
  return (
    <div className="bg-muted px-4 py-3.5 border-t border-border shrink-0 text-[11px] text-muted-foreground flex gap-2">
      <Info size={14} className="text-primary shrink-0 mt-0.5" />
      <div>
        <span className="font-semibold text-accent-strong">
          Support dynamic placeholders:
        </span>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {PLACEHOLDERS.map((v) => (
            <code
              key={v}
              className="bg-background px-1 py-0.5 rounded border border-border/60 text-primary font-mono select-all cursor-pointer hover:bg-muted/80"
              onMouseDown={(e) => {
                e.preventDefault();
                onInsert(`{${v}}`);
              }}
              title="Click to insert"
            >
              &#123;{v}&#125;
            </code>
          ))}
        </div>
      </div>
    </div>
  );
}
