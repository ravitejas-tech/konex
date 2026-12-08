import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Plus,
  Trash2,
  Pencil,
  X,
  Save,
  FileText,
  Sparkles,
  Folder,
  ArrowLeft,
  GraduationCap,
} from "lucide-react";
import { createRecord, deleteRecord, listRecords, updateRecord } from "../api/records";
import { useAuthStore } from "../store/auth";
import type { EmailTemplate, GenerateTemplateResponse } from "../types";
import EmailEditor from "../components/EmailEditor";
import AITemplateGenerator from "../components/AITemplateGenerator";
import { confirmToast } from "../lib/confirmToast";
import LearningsModal from "../components/LearningsModal";
import { draftTemplateLearnings, saveTemplateLearnings } from "../api/aiTemplates";

interface TemplateForm {
  name: string;
  subject: string;
  body_html: string;
  body_text: string;
  category: string;
  is_system: boolean;
}

type PocketBaseEmailTemplate = Omit<EmailTemplate, "id"> & { id: string };

const emptyForm = (): TemplateForm => ({
  name: "",
  subject: "",
  body_html: "",
  body_text: "",
  category: "",
  is_system: false,
});

export default function EmailTemplates() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const isAdmin = user?.role === "admin";

  const [showForm, setShowForm] = useState(false);
  const [isAddingNewCategory, setIsAddingNewCategory] = useState(false);
  const [form, setForm] = useState<TemplateForm>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"all" | "system" | "custom">("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [learningsFor, setLearningsFor] = useState<PocketBaseEmailTemplate | null>(null);

  const { data: templates = [], isLoading, isError } = useQuery<PocketBaseEmailTemplate[]>({
    queryKey: ["email-templates"],
    queryFn: () => listRecords<PocketBaseEmailTemplate>("email_templates", { sort: "-created" }),
  });

  const createMutation = useMutation({
    mutationFn: (data: TemplateForm) =>
      createRecord("email_templates", {
        ...data,
        created_by: user?.username ?? "",
        created: new Date().toISOString(),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email-templates"] });
      toast.success("Email template created");
      setForm(emptyForm());
      setShowForm(false);
      setShowAiDrawer(false);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Failed to create template");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<TemplateForm> }) =>
      updateRecord("email_templates", id, { ...data, updated: new Date().toISOString() }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email-templates"] });
      toast.success("Email template updated");
      setEditingId(null);
      setShowForm(false);
      setForm(emptyForm());
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Failed to update template");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteRecord("email_templates", id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email-templates"] });
      toast.success("Email template deleted");
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Failed to delete template");
    },
  });

  const handleDelete = (id: string, isSystem: boolean) => {
    if (isSystem && !isAdmin) {
      toast.error("Only admins can delete system templates");
      return;
    }
    confirmToast({
      message: "Are you sure you want to delete this email template?",
      onConfirm: () => deleteMutation.mutate(id),
    });
  };

  const startEdit = (t: PocketBaseEmailTemplate) => {
    setEditingId(t.id);
    setForm({
      name: t.name,
      subject: t.subject,
      body_html: t.body_html,
      body_text: t.body_text || "",
      category: t.category || "",
      is_system: t.is_system,
    });
    const existingCats = Array.from(
      new Set(templates.map((temp) => temp.category).filter(Boolean) as string[]),
    );
    setIsAddingNewCategory(!!(t.category && !existingCats.includes(t.category)));
    setShowAiDrawer(false);
    setShowForm(true);
  };

  const handleCancel = () => {
    setEditingId(null);
    setForm(emptyForm());
    setIsAddingNewCategory(false);
    setShowAiDrawer(false);
    setShowForm(false);
  };

  const handleSave = () => {
    if (editingId) {
      updateMutation.mutate({ id: editingId, data: form });
    } else {
      createMutation.mutate(form);
    }
  };

  const categories = [
    "all",
    ...Array.from(
      new Set(templates.map((t) => t.category).filter(Boolean) as string[]),
    ),
  ];

  const filteredTemplates = templates.filter((t) => {
    const matchesTab =
      activeTab === "all" ||
      (activeTab === "system" && t.is_system) ||
      (activeTab === "custom" && !t.is_system);
    const matchesCategory =
      selectedCategory === "all" || t.category === selectedCategory;
    return matchesTab && matchesCategory;
  });

  // --- Full-page editor mode: breaks out of layout padding, fills main area ---
  if (showForm) {
    return (
      <div className="-mx-6 -my-6 md:-mx-8 md:-my-8 h-screen flex flex-col overflow-hidden bg-background">
        {/* Page header */}
        <div className="shrink-0 border-b border-border bg-card px-6 py-3 space-y-3">
          {/* Title + actions row */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={handleCancel}
                className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft size={16} />
                <span className="font-medium">Back to Templates</span>
              </button>
              <span className="text-border">|</span>
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Sparkles size={14} className="text-primary animate-pulse" />
                {editingId ? "Edit Email Template" : "New Email Template"}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowAiDrawer(!showAiDrawer)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  showAiDrawer
                    ? "bg-primary/10 border-primary/30 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sparkles size={12} />
                AI Assistant
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={createMutation.isPending || updateMutation.isPending}
                className="button-primary px-4 py-1.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold disabled:opacity-60"
              >
                <Save size={13} />
                {createMutation.isPending || updateMutation.isPending
                  ? "Saving…"
                  : editingId
                  ? "Update template"
                  : "Create template"}
              </button>
            </div>
          </div>

            {/* Metadata fields row */}
            <div className="flex items-end gap-3 flex-wrap">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[10px] font-semibold text-muted-foreground mb-1 uppercase tracking-wide">
                  Template Name <span className="text-destructive">*</span>
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Cold Outreach v1"
                  className="input h-8 text-sm py-0"
                />
              </div>

              <div className="w-44">
                <label className="block text-[10px] font-semibold text-muted-foreground mb-1 uppercase tracking-wide">
                  Category
                </label>
                {isAddingNewCategory ? (
                  <div className="flex gap-2 items-center">
                    <input
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      placeholder="New category"
                      className="input h-8 text-sm py-0"
                    />
                    <button
                      type="button"
                      onClick={() => { setIsAddingNewCategory(false); setForm({ ...form, category: "" }); }}
                      className="text-xs text-primary font-bold hover:underline shrink-0"
                    >
                      ← Back
                    </button>
                  </div>
                ) : (
                  <select
                    value={form.category}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__other__") {
                        setIsAddingNewCategory(true);
                        setForm({ ...form, category: "" });
                      } else {
                        setForm({ ...form, category: val });
                      }
                    }}
                    className="input h-8 text-sm py-0 w-full"
                  >
                    <option value="">No Category</option>
                    {Array.from(
                      new Set(templates.map((t) => t.category).filter(Boolean) as string[]),
                    ).map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                    <option value="__other__">+ New Category…</option>
                  </select>
                )}
              </div>

              <div className="flex-[2] min-w-[200px]">
                <label className="block text-[10px] font-semibold text-muted-foreground mb-1 uppercase tracking-wide">
                  Subject Line <span className="text-destructive">*</span>
                </label>
                <input
                  required
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  placeholder="e.g. Quick question about {company}"
                  className="input h-8 text-sm py-0"
                />
              </div>

              {isAdmin && (
                <label className="flex items-center gap-2 text-xs font-semibold select-none cursor-pointer shrink-0 pb-1">
                  <input
                    type="checkbox"
                    checked={form.is_system}
                    onChange={(e) => setForm({ ...form, is_system: e.target.checked })}
                    className="rounded border-input text-primary"
                  />
                  <span className="text-muted-foreground whitespace-nowrap">System Template</span>
                </label>
              )}
            </div>
          </div>

          {/* Full-height editor + AI sidebar */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0">
              <EmailEditor
                value={form.body_html}
                onChange={(val) => setForm({ ...form, body_html: val })}
                subject={form.subject}
                placeholder="Design your email template using the rich text tools in the Visual Editor tab…"
              />
            </div>

            {/* AI Assistant — full-height right sidebar */}
            {showAiDrawer && (
              <div className="w-96 shrink-0 border-l border-border flex flex-col bg-card">
                <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
                  <h3 className="font-semibold text-sm flex items-center gap-2">
                    <Sparkles size={13} className="text-primary" />
                    AI Template Assistant
                  </h3>
                  <button
                    onClick={() => setShowAiDrawer(false)}
                    className="p-0.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden">
                  <AITemplateGenerator
                    currentSubject={form.subject}
                    currentBody={form.body_html}
                    onGenerated={(gen: GenerateTemplateResponse) => {
                      setForm((prev) => ({
                        ...prev,
                        name: gen.name,
                        subject: gen.subject,
                        body_html: gen.body,
                      }));
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      );
  }

  // --- List view ---
  return (
    <>
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Email Templates</h1>
          <p className="text-sm text-muted-foreground mt-0.5 font-medium">
            Pre-designed subject and body layouts to quickly launch email blasts
          </p>
        </div>
        <button
          onClick={() => {
            setEditingId(null);
            setForm(emptyForm());
            setIsAddingNewCategory(false);
            setShowForm(true);
          }}
          className="flex items-center gap-1.5 button-primary rounded-lg px-4 py-2 text-sm font-medium transition-colors"
        >
          <Plus size={14} />
          Create template
        </button>
      </div>

      <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4 items-center justify-between border-b border-border pb-3">
            <div className="flex gap-2 p-1 bg-muted rounded-lg shrink-0">
              {(["all", "system", "custom"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                    activeTab === tab
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab === "all"
                    ? "All Templates"
                    : tab === "system"
                    ? "System Presets"
                    : "My Templates"}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold">
              <Folder size={14} className="text-muted-foreground" />
              <span>Category:</span>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="input py-1 px-2.5 text-xs w-auto font-medium"
              >
                <option value="all">All Categories</option>
                {categories
                  .filter((c) => c !== "all")
                  .map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {isLoading ? (
            <div className="text-sm text-muted-foreground py-16 text-center">
              <FileText size={24} className="animate-pulse text-primary/45 mx-auto mb-2" />
              Loading templates…
            </div>
          ) : isError ? (
            <div role="alert" className="py-16 text-center text-sm text-destructive">
              Unable to load email templates from PocketBase.
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="surface p-12 text-center max-w-lg mx-auto">
              <FileText size={40} className="mx-auto text-muted-foreground mb-4" />
              <h3 className="font-semibold text-foreground text-sm">
                No email templates found
              </h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-[280px] mx-auto">
                {activeTab === "custom"
                  ? "You haven't created any custom templates yet."
                  : "No templates match your current filters."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto surface">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className="p-4 text-xs font-semibold text-muted-foreground">Name</th>
                    <th className="p-4 text-xs font-semibold text-muted-foreground">Category</th>
                    <th className="p-4 text-xs font-semibold text-muted-foreground">Subject Line</th>
                    <th className="p-4 text-xs font-semibold text-muted-foreground">Created By</th>
                    <th className="p-4 text-xs font-semibold text-muted-foreground">Date Created</th>
                    <th className="p-4 text-xs font-semibold text-muted-foreground text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredTemplates.map((t) => {
                    const canEdit = isAdmin || !t.is_system;
                    return (
                      <tr 
                        key={t.id} 
                        onClick={() => canEdit && startEdit(t)}
                        className={`transition-colors ${canEdit ? 'cursor-pointer hover:bg-muted/35' : 'hover:bg-muted/10'}`}
                      >
                        <td className="p-4 font-semibold text-foreground">
                          <div className="flex items-center gap-2">
                            <span>{t.name}</span>
                            {t.is_system ? (
                              <span className="text-[9px] font-extrabold uppercase tracking-wider bg-primary/10 text-primary px-2 py-0.5 rounded border border-primary/20">
                                System
                              </span>
                            ) : (
                              <span className="text-[9px] font-extrabold uppercase tracking-wider bg-muted text-muted-foreground px-2 py-0.5 rounded border border-border/80">
                                Personal
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 text-muted-foreground font-medium">
                          {t.category ? (
                            <span className="bg-muted/50 px-2 py-1 rounded text-xs border border-border/40">
                              {t.category}
                            </span>
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                        <td
                          className="p-4 text-accent-strong max-w-xs truncate"
                          title={t.subject}
                        >
                          {t.subject}
                        </td>
                        <td className="p-4 text-muted-foreground font-medium">
                          {t.created_by === user?.username ? "Me" : t.created_by}
                        </td>
                        <td className="p-4 text-muted-foreground">
                          {new Date(t.created).toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </td>
                        <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setLearningsFor(t)}
                              className="p-1.5 hover:bg-muted text-muted-foreground hover:text-foreground rounded border border-border/40 transition-colors"
                              title="Capture learnings"
                            >
                              <GraduationCap size={13} />
                            </button>
                            {canEdit && (
                              <button
                                onClick={() => startEdit(t)}
                                className="p-1.5 hover:bg-muted text-muted-foreground hover:text-foreground rounded border border-border/40 transition-colors"
                                title="Edit Template"
                              >
                                <Pencil size={13} />
                              </button>
                            )}
                            {canEdit && (
                              <button
                                onClick={() => handleDelete(t.id, t.is_system)}
                                className="p-1.5 hover:bg-destructive/10 text-destructive rounded border border-destructive/20 transition-colors"
                                title="Delete Template"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {learningsFor && (
        <LearningsModal
          subject="email template"
          placeholder="e.g. Sent to 40 furniture brands: 6 replies, 2 booked consultations. The short subject line worked; the second paragraph felt too long…"
          draftLearnings={(outcome) => draftTemplateLearnings(learningsFor.id, outcome)}
          saveLearnings={(entries) => saveTemplateLearnings(learningsFor.id, entries)}
          onClose={() => setLearningsFor(null)}
        />
      )}
    </>
  );
}
