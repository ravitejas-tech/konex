import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles, Loader2, Link2, ArrowUp } from "lucide-react";
import { isAxiosError } from "axios";
import { generateAITemplate, PocketBaseGenerateTemplateRequest } from "../api/aiTemplates";
import { listMarketingCampaigns } from "../api/calendar";
import { listLeads } from "../api/leads";
import toast from "react-hot-toast";
import { GenerateTemplateResponse } from "../types";

interface AITemplateGeneratorProps {
  onGenerated: (template: GenerateTemplateResponse) => void;
  currentSubject?: string;
  currentBody?: string;
}

export default function AITemplateGenerator({
  onGenerated,
  currentSubject,
  currentBody,
}: AITemplateGeneratorProps) {
  const [prompt, setPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState<string | undefined>(undefined);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | undefined>(undefined);
  const [chatHistory, setChatHistory] = useState<{ role: 'user' | 'assistant', content: string }[]>([]);
  const [llmHistory, setLlmHistory] = useState<{ role: 'user' | 'assistant', content: string }[]>([]);

  // Fetch campaigns for optional context linking
  const { data: campaigns = [], error: campaignError } = useQuery({
    queryKey: ["ai-template-campaigns"],
    queryFn: listMarketingCampaigns,
  });

  // Fetch leads for optional context linking
  const { data: leadsResponse, error: leadError } = useQuery({
    queryKey: ["ai-template-leads"],
    queryFn: () => listLeads({ page: 1, perPage: 100 }),
  });
  const leads = leadsResponse?.items || [];

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating) return;
    
    const userMessage = prompt.trim();
    setChatHistory(prev => [...prev, { role: 'user', content: userMessage }]);
    setPrompt("");
    setIsGenerating(true);

    try {
      const payload: PocketBaseGenerateTemplateRequest = {
        prompt: userMessage,
        lead_id: selectedLeadId,
        campaign_id: selectedCampaignId,
        history: llmHistory,
        current_subject: currentSubject,
        current_body: currentBody,
      };

      const data = await generateAITemplate(payload);
      onGenerated(data);

      setLlmHistory(prev => [
        ...prev,
        { role: 'user', content: userMessage },
        {
          role: 'assistant',
          content: `Subject: ${data.subject}\n\n${data.body}`,
        },
      ]);

      setChatHistory(prev => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply?.trim()
            || "Done — I've updated the template on the left. Let me know what you'd like to change.",
        }
      ]);
    } catch (err: unknown) {
      const response = isAxiosError<{ message?: string; detail?: string }>(err) ? err.response?.data : undefined;
      const errorMsg = response?.message || response?.detail || "Failed to generate template.";
      setChatHistory(prev => [...prev, { role: 'assistant', content: `Error: ${errorMsg}` }]);
      toast.error(errorMsg);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {chatHistory.length === 0 ? (
          <div className="text-center py-8 px-4">
            <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-3">
              <Sparkles size={20} className="text-primary" />
            </div>
            <p className="text-xs font-medium text-foreground">How can I help you today?</p>
            <p className="text-[10px] text-muted-foreground mt-1">
              "Write a follow-up email for a lead who didn't respond to my first message"
            </p>
          </div>
        ) : (
          chatHistory.map((msg, i) => (
            <div 
              key={i} 
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div 
                className={`max-w-[90%] rounded-2xl px-3 py-2 text-[11px] leading-relaxed ${
                  msg.role === 'user' 
                    ? 'bg-primary text-primary-foreground rounded-tr-none' 
                    : 'bg-muted text-foreground rounded-tl-none border border-border/50'
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))
        )}
        {isGenerating && (
          <div className="flex justify-start">
            <div className="bg-muted text-foreground rounded-2xl rounded-tl-none border border-border/50 px-3 py-2">
              <Loader2 size={12} className="animate-spin text-primary" />
            </div>
          </div>
        )}
      </div>

      {/* Input Area */}
      <div className="p-3 border-t border-border bg-muted/30 space-y-3">
        {/* Optional Context Drops */}
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <label className="font-medium text-muted-foreground mb-1 flex items-center gap-1">
              <Link2 size={10} className="text-primary" /> Campaign Context
            </label>
            <select
              value={selectedCampaignId || ""}
              onChange={(e) => setSelectedCampaignId(e.target.value || undefined)}
              className="w-full bg-background border border-input rounded py-1 px-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              disabled={isGenerating}
            >
              <option value="">-- No campaign --</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-medium text-muted-foreground mb-1 flex items-center gap-1">
              <Link2 size={10} className="text-primary" /> Lead Context
            </label>
            <select
              value={selectedLeadId || ""}
              onChange={(e) => setSelectedLeadId(e.target.value || undefined)}
              className="w-full bg-background border border-input rounded py-1 px-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              disabled={isGenerating}
            >
              <option value="">-- No lead --</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} {l.company ? `(${l.company})` : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        {(campaignError || leadError) && (
          <p role="alert" className="text-[10px] text-destructive">
            Could not load {campaignError && leadError ? "campaign and lead" : campaignError ? "campaign" : "lead"} context. Check your access or try again.
          </p>
        )}

        <div className="relative">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Type a prompt..."
            className="input min-h-[60px] max-h-[120px] resize-none py-2.5 px-3 text-[11px] leading-tight bg-background pr-12"
            disabled={isGenerating}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleGenerate();
              }
            }}
          />
          <button
            onClick={handleGenerate}
            disabled={isGenerating || !prompt.trim()}
            aria-label="Send"
            className="absolute right-2.5 bottom-2.5 flex items-center justify-center w-7 h-7 rounded-full bg-primary text-primary-foreground hover:bg-primary-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm"
          >
            {isGenerating ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <ArrowUp size={15} strokeWidth={2.5} />
            )}
          </button>
        </div>
        <p className="text-[9px] text-muted-foreground mt-1 text-center">
          {selectedLeadId ? (
            <>Using this lead's real details — no placeholders needed.</>
          ) : (
            <>Placeholders like <span className="font-mono">{'{name}'}</span> are preserved.</>
          )}
        </p>
      </div>
    </div>
  );
}