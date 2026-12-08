import { useState, useRef, useEffect } from "react";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  ListOrdered,
  Code,
  Tag,
  Square,
  ChevronDown,
  Eye,
  FileText,
  Undo,
  Eraser,
} from "lucide-react";
import toast from "react-hot-toast";
import CtaButtonModal from "./CtaButtonModal";
import EmailEditorHelpBox from "./EmailEditorHelpBox";
import { useAuthStore } from "../store/auth";

interface EmailEditorProps {
  value: string;
  onChange: (val: string) => void;
  subject?: string;
  placeholder?: string;
}

const previewHtml = (html: string, sender: { name: string; email: string }) => {
  if (!html) return "";
  return html
    .replace(/\{\s*name\s*\}/gi, "John Doe")
    .replace(/\{\s*email\s*\}/gi, "john.doe@example.com")
    .replace(/\{\s*company\s*\}/gi, "Acme Industries")
    .replace(/\{\s*title\s*\}/gi, "VP of Growth")
    .replace(/\{\s*city\s*\}/gi, "San Francisco")
    .replace(/\{\s*state\s*\}/gi, "California")
    .replace(/\{\s*country\s*\}/gi, "United States")
    .replace(/\{\s*industry\s*\}/gi, "Software & Tech")
    .replace(/\{\s*website\s*\}/gi, "www.acme-corp.com")
    .replace(/\{\s*category\s*\}/gi, "B2B Enterprise")
    .replace(/\{\s*sender_name\s*\}/gi, sender.name)
    .replace(/\{\s*sender_email\s*\}/gi, sender.email);
};

export default function EmailEditor({
  value,
  onChange,
  subject = "",
  placeholder = "Design your beautiful email template visually…",
}: EmailEditorProps) {
  const user = useAuthStore((state) => state.user);
  const sender = { name: user?.name || user?.username || "", email: user?.email || "" };
  const [activeTab, setActiveTab] = useState<"visual" | "html" | "preview">(
    "preview",
  );
  const editableRef = useRef<HTMLDivElement>(null);
  const isInternalChangeRef = useRef(false);

  // CTA Button modal state
  const [showCtaModal, setShowCtaModal] = useState(false);

  // 1. Reset flag and initialize innerHTML on tab switch to visual
  useEffect(() => {
    if (activeTab === "visual" && editableRef.current) {
      isInternalChangeRef.current = false;
      editableRef.current.innerHTML = value || "<p><br></p>";
    }
  }, [activeTab]);

  // 2. Keep the editable area in sync with the value prop safely during active visual editing
  useEffect(() => {
    if (activeTab === "visual" && editableRef.current) {
      if (isInternalChangeRef.current) {
        isInternalChangeRef.current = false;
        return;
      }
      if (editableRef.current.innerHTML !== value) {
        editableRef.current.innerHTML = value || "<p><br></p>";
      }
    }
  }, [value]);

  const handleInput = () => {
    if (editableRef.current) {
      isInternalChangeRef.current = true;
      onChange(editableRef.current.innerHTML);
    }
  };

  // Formatting helpers using native execCommand
  const format = (command: string, arg: string = "") => {
    isInternalChangeRef.current = true;
    document.execCommand(command, false, arg);
    handleInput();
    if (editableRef.current) {
      editableRef.current.focus();
    }
  };

  // Robust formatting reset (clear all inline styling and reset element blocks back to paragraph)
  const clearFormatting = () => {
    isInternalChangeRef.current = true;
    document.execCommand("removeFormat", false);
    document.execCommand("formatBlock", false, "<p>");
    document.execCommand("styleWithCSS", false, "false");
    handleInput();
    if (editableRef.current) {
      editableRef.current.focus();
    }
  };

  // Insert a placeholder at the current cursor position
  const insertPlaceholder = (tag: string) => {
    if (activeTab === "html") {
      const textarea = document.getElementById(
        "html-textarea",
      ) as HTMLTextAreaElement;
      if (textarea) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const text = textarea.value;
        const newText = text.substring(0, start) + tag + text.substring(end);
        onChange(newText);
        setTimeout(() => {
          textarea.focus();
          textarea.selectionStart = textarea.selectionEnd = start + tag.length;
        }, 10);
      }
      return;
    }

    if (activeTab !== "visual") {
      toast.error("Switch to Visual or HTML Editor mode first");
      return;
    }

    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) {
      toast.error("Place your cursor in the editor area first");
      return;
    }

    const range = selection.getRangeAt(0);
    let container = range.commonAncestorContainer;
    if (container.nodeType === 3)
      container = container.parentNode as HTMLElement;

    const editor = editableRef.current;
    if (editor && !editor.contains(container)) {
      toast.error("Place your cursor inside the text area first");
      return;
    }

    range.deleteContents();
    const textNode = document.createTextNode(tag);
    range.insertNode(textNode);

    range.setStartAfter(textNode);
    range.setEndAfter(textNode);
    selection.removeAllRanges();
    selection.addRange(range);

    handleInput();
    editor?.focus();
  };

  // Insert call-to-action button
  const handleInsertCta = (label: string, url: string, bg: string, text: string) => {
    if (!label || !url) {
      toast.error("Please enter button text and link URL");
      return;
    }

    const buttonHtml = `
      <a href="${url}" target="_blank" style="display: inline-block; background-color: ${bg}; color: ${text}; padding: 10px 22px; font-family: Oxanium, sans-serif; font-weight: bold; text-decoration: none; border-radius: 6px; margin: 12px 0; text-align: center; border: none; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
        ${label}
      </a>
    `;

    if (activeTab === "html") {
      const textarea = document.getElementById(
        "html-textarea",
      ) as HTMLTextAreaElement;
      if (textarea) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const textVal = textarea.value;
        const newText =
          textVal.substring(0, start) + buttonHtml + textVal.substring(end);
        onChange(newText);
      }
      setShowCtaModal(false);
      return;
    }

    if (activeTab !== "visual") {
      toast.error("Switch to Visual or HTML Editor mode first");
      return;
    }

    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) {
      toast.error("Place your cursor inside the text area first");
      return;
    }

    const range = selection.getRangeAt(0);
    let container = range.commonAncestorContainer;
    if (container.nodeType === 3)
      container = container.parentNode as HTMLElement;

    const editor = editableRef.current;
    if (editor && !editor.contains(container)) {
      toast.error("Place your cursor inside the text area first");
      return;
    }

    range.deleteContents();
    const wrapper = document.createElement("div");
    wrapper.innerHTML = buttonHtml.trim();
    const node = wrapper.firstChild;

    if (node) {
      range.insertNode(node);
      const brNode = document.createElement("p");
      brNode.innerHTML = "<br>";
      node.parentNode?.insertBefore(brNode, node.nextSibling);

      range.setStartAfter(node);
      range.setEndAfter(node);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    handleInput();
    setShowCtaModal(false);
    editor?.focus();
  };

  const standardPlaceholders = [
    { label: "Recipient Name", tag: "{name}" },
    { label: "Recipient Email", tag: "{email}" },
    { label: "Company Name", tag: "{company}" },
    { label: "Job Title", tag: "{title}" },
    { label: "City", tag: "{city}" },
    { label: "Industry", tag: "{industry}" },
    { label: "Sender Name", tag: "{sender_name}" },
    { label: "Sender Email", tag: "{sender_email}" },
  ];

  return (
    <div className="flex flex-col h-full bg-card rounded-xl border border-border overflow-hidden">
      {/* Dynamic List Bullet Style Fix for Visual Editor */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .email-editor-content ul {
          list-style-type: disc !important;
          list-style-position: inside !important;
          margin-left: 1.5rem !important;
          padding-left: 0.5rem !important;
          margin-top: 8px !important;
          margin-bottom: 8px !important;
          display: block !important;
        }
        .email-editor-content ol {
          list-style-type: decimal !important;
          list-style-position: inside !important;
          margin-left: 1.5rem !important;
          padding-left: 0.5rem !important;
          margin-top: 8px !important;
          margin-bottom: 8px !important;
          display: block !important;
        }
        .email-editor-content li {
          display: list-item !important;
          list-style-type: inherit !important;
          list-style-position: inherit !important;
          margin-bottom: 4px !important;
        }
        .email-editor-content h1 {
          font-size: 1.75rem !important;
          font-weight: bold !important;
          margin-top: 14px !important;
          margin-bottom: 8px !important;
        }
        .email-editor-content h2 {
          font-size: 1.35rem !important;
          font-weight: bold !important;
          margin-top: 12px !important;
          margin-bottom: 6px !important;
        }
        .email-editor-content p {
          margin-top: 0 !important;
          margin-bottom: 12px !important;
        }
      `,
        }}
      />

      {/* Editor Sub-Header Tabs */}
      <div className="bg-muted px-4 py-2 border-b border-border flex items-center justify-between shrink-0">
        <div className="flex gap-1.5 p-0.5 bg-background rounded-lg border border-border/40">
          <button
            type="button"
            onClick={() => setActiveTab("preview")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "preview"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Eye
              size={12}
              className={activeTab === "preview" ? "text-primary" : ""}
            />
            <span>Live Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("html")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "html"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Code
              size={12}
              className={activeTab === "html" ? "text-primary" : ""}
            />
            <span>HTML Editor</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("visual")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
              activeTab === "visual"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText
              size={12}
              className={activeTab === "visual" ? "text-primary" : ""}
            />
            <span>Visual Editor</span>
          </button>
        </div>

        {/* Mode-specific tag inserts indicator */}
        {(activeTab === "visual" || activeTab === "html") && (
          <div className="flex items-center gap-2">
            {/* Insert Tag Dropdown */}
            <div className="relative group">
              <button
                type="button"
                className="flex items-center gap-1 text-[11px] font-semibold border border-border bg-background px-2.5 py-1 rounded hover:bg-muted text-foreground transition-colors"
              >
                <Tag size={11} className="text-primary" />
                <span>Insert tag</span>
                <ChevronDown size={10} />
              </button>
              <div className="absolute right-0 mt-1 z-30 hidden group-focus-within:block group-hover:block bg-card border border-border shadow-lg rounded-md py-1 min-w-[160px] max-h-48 overflow-y-auto">
                {standardPlaceholders.map((p) => (
                  <button
                    key={p.tag}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertPlaceholder(p.tag);
                    }}
                    className="w-full text-left px-3 py-1.5 text-[11px] hover:bg-muted text-foreground transition-colors"
                  >
                    <span className="font-medium">{p.label}</span>{" "}
                    <code className="text-primary float-right font-mono text-[10px]">
                      &#123;{p.tag.slice(1, -1)}&#125;
                    </code>
                  </button>
                ))}
              </div>
            </div>

            {/* CTA Button */}
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setShowCtaModal(true);
              }}
              className="flex items-center gap-1 text-[11px] font-semibold border border-border bg-background px-2.5 py-1 rounded hover:bg-muted text-foreground transition-colors"
            >
              <Square size={11} className="text-primary fill-primary/10" />
              <span>Add CTA Button</span>
            </button>
          </div>
        )}
      </div>

      {/* Formatting Toolbar - Only visible in Visual Editor mode */}
      {activeTab === "visual" && (
        <div className="bg-muted/40 px-4 py-2 border-b border-border flex flex-wrap items-center gap-1 shrink-0">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("bold");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <Bold size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Bold (Ctrl+B)
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("italic");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <Italic size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Italic (Ctrl+I)
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("underline");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <Underline size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Underline (Ctrl+U)
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("strikeThrough");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <Strikethrough size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Strikethrough
            </span>
          </button>

          <div className="w-[1px] h-4 bg-border mx-1.5" />

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("formatBlock", "<h1>");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded font-bold text-xs transition-colors"
          >
            H1
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Heading 1
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("formatBlock", "<h2>");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded font-semibold text-xs transition-colors"
          >
            H2
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Heading 2
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("formatBlock", "<p>");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded text-xs transition-colors"
          >
            Paragraph
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Normal Paragraph
            </span>
          </button>

          <div className="w-[1px] h-4 bg-border mx-1.5" />

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("insertUnorderedList");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <List size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Bullet List (Points)
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("insertOrderedList");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <ListOrdered size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Numbered List
            </span>
          </button>

          <div className="w-[1px] h-4 bg-border mx-1.5" />

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("justifyLeft");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <AlignLeft size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Align Left
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("justifyCenter");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <AlignCenter size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Align Center
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("justifyRight");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <AlignRight size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Align Right
            </span>
          </button>

          <div className="w-[1px] h-4 bg-border mx-1.5" />

          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              format("undo");
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <Undo size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Undo Last Action (Ctrl+Z)
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              clearFormatting();
            }}
            className="relative group p-1.5 hover:bg-background text-muted-foreground hover:text-foreground rounded transition-colors"
          >
            <Eraser size={14} />
            <span className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] font-bold text-card-foreground bg-card border border-border rounded shadow-lg opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 whitespace-nowrap z-50">
              Clear Selection Formatting (Reset highlight to normal paragraph)
            </span>
          </button>
        </div>
      )}

      {/* Editor Content Area */}
      <div className="flex-1 min-h-0 relative overflow-hidden bg-background text-foreground flex flex-col">
        {activeTab === "visual" && (
          <div className="flex-1 relative overflow-hidden flex flex-col">
            <div
              ref={editableRef}
              contentEditable
              onInput={handleInput}
              onBlur={handleInput}
              className="flex-1 p-6 overflow-y-auto outline-none max-w-none text-foreground bg-background email-editor-content"
              style={{
                fontFamily:
                  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
                lineHeight: "1.6",
              }}
            />
            {!value && (
              <div className="absolute top-6 left-6 text-sm text-muted-foreground/60 pointer-events-none select-none">
                {placeholder}
              </div>
            )}
          </div>
        )}

        {activeTab === "html" && (
          <textarea
            id="html-textarea"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Write or paste your custom HTML code here…"
            className="flex-1 p-6 font-mono text-xs text-foreground bg-background border-none outline-none resize-none overflow-y-auto"
            style={{
              backgroundColor: "var(--background)",
              color: "var(--foreground)",
            }}
          />
        )}

        {activeTab === "preview" && (
          <div className="flex-1 flex flex-col overflow-hidden bg-muted/20">
            {/* Email Header Mockup */}
            <div className="px-5 py-3 border-b border-border bg-muted/40 text-xs space-y-1.5 shrink-0 select-none">
              <div className="flex items-center gap-1 text-muted-foreground font-semibold">
                Subject:{" "}
                <span className="text-foreground font-normal">
                  {previewHtml(subject, sender) || "(No Subject)"}
                </span>
              </div>
              <div className="flex items-center gap-1 text-muted-foreground font-semibold">
                From:{" "}
                <span className="text-foreground font-normal">
                  Konex campaigns &lt;campaigns@example.com&gt;
                </span>
              </div>
              <div className="flex items-center gap-1 text-muted-foreground font-semibold">
                To:{" "}
                <span className="text-foreground font-normal">
                  John Doe &lt;john.doe@example.com&gt; (VP of Growth @ Acme
                  Industries)
                </span>
              </div>
            </div>

            {/* Email Body Mockup */}
            <div className="flex-1 bg-white relative">
              {value ? (
                <iframe
                  srcDoc={`
                    <html>
                      <head>
                        <style>
                          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #4A3B33; line-height: 1.5; padding: 24px; margin: 0; background-color: #ffffff; }
                          p { margin-top: 0; margin-bottom: 1em; }
                          strong { color: #B45309; }
                          ul { list-style-type: disc !important; margin-left: 20px !important; padding-left: 10px !important; }
                          ol { list-style-type: decimal !important; margin-left: 20px !important; padding-left: 10px !important; }
                          li { display: list-item !important; margin-bottom: 4px !important; }
                        </style>
                      </head>
                      <body>
                        ${previewHtml(value, sender)}
                      </body>
                    </html>
                  `}
                  className="w-full h-full border-none bg-white"
                  sandbox="allow-same-origin allow-scripts"
                  title="Mockup email live preview"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground text-center p-6 bg-white select-none">
                  <FileText
                    size={32}
                    className="text-muted-foreground/30 mb-2"
                  />
                  <p className="text-xs font-semibold text-muted-foreground/80">
                    No email body content to preview
                  </p>
                  <p className="text-[10px] text-muted-foreground/60 mt-1">
                    Return to the Visual or HTML Editor tab to add some text
                    first.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Help box footer - Only shown in editors */}
      {(activeTab === "visual" || activeTab === "html") && (
        <EmailEditorHelpBox onInsert={insertPlaceholder} />
      )}

      {/* CTA Button Popover Modal */}
      <CtaButtonModal
        show={showCtaModal}
        onClose={() => setShowCtaModal(false)}
        onInsert={handleInsertCta}
      />
    </div>
  );
}
