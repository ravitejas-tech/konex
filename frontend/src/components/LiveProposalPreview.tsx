import { useState, useMemo } from 'react'
import {
  Eye,
  Mail,
  Building2,
  FileText,
  Paperclip,
  Clock,
  Calendar,
  Sun,
  Moon,
} from 'lucide-react'
import type { Lead, SenderAccount } from '../types'

const fmtSize = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`

/** Replace placeholders like {{name}}, {company}, {sender_name} in HTML */
export function renderBodyVariables(
  html: string,
  lead: (Omit<Lead, 'id'> & { id: string | number }) | null,
  sender: (Omit<SenderAccount, 'id'> & { id: string | number }) | null,
  extra: { deadline?: string; reminder?: string } = {}
): string {
  if (!html) return ''

  const todayStr = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  const deadlineStr = extra.deadline
    ? new Date(extra.deadline).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''

  const reminderStr = extra.reminder
    ? new Date(extra.reminder).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''

  const nameParts = lead?.name ? lead.name.trim().split(/\s+/) : []
  const firstName = nameParts.length > 0 ? nameParts[0] : ''
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : ''

  const vars: Record<string, { val: string; label: string }> = {
    name: { val: lead?.name || '', label: 'Lead Name' },
    lead_name: { val: lead?.name || '', label: 'Lead Name' },
    first_name: { val: firstName, label: 'First Name' },
    last_name: { val: lastName, label: 'Last Name' },
    email: { val: lead?.email || '', label: 'Lead Email' },
    lead_email: { val: lead?.email || '', label: 'Lead Email' },
    company: { val: lead?.company || '', label: 'Company' },
    title: { val: lead?.title || '', label: 'Job Title' },
    phone: { val: lead?.phone || '', label: 'Phone' },
    industry: { val: lead?.industry || '', label: 'Industry' },
    city: { val: lead?.city || '', label: 'City' },
    state: { val: lead?.state || '', label: 'State' },
    country: { val: lead?.country || '', label: 'Country' },
    website: { val: lead?.website || '', label: 'Website' },
    category: { val: lead?.category || '', label: 'Category' },
    source: { val: lead?.source || '', label: 'Source' },
    linkedin_url: { val: lead?.linkedin_url || '', label: 'LinkedIn URL' },
    sender_name: { val: sender?.name || '', label: 'Sender Name' },
    sender_email: { val: sender?.email || '', label: 'Sender Email' },
    date: { val: todayStr, label: 'Date' },
    today: { val: todayStr, label: 'Date' },
    deadline: { val: deadlineStr, label: 'Deadline' },
    reminder: { val: reminderStr, label: 'Reminder Date' },
  }

  return html.replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (match, key) => {
    const lowerKey = key.toLowerCase()
    const item = vars[lowerKey]

    if (item) {
      if (item.val) {
        return item.val
      }
      return `<span style="background-color: rgba(249, 115, 22, 0.15); color: #F97316; padding: 1px 6px; border-radius: 4px; font-weight: 600; font-size: 0.85em; border: 1px dashed rgba(249, 115, 22, 0.4);" title="${item.label} missing">[${item.label}]</span>`
    }
    return match
  })
}

/** Replace placeholders in plain text subject line */
export function renderSubjectVariables(
  subject: string,
  lead: (Omit<Lead, 'id'> & { id: string | number }) | null,
  sender: (Omit<SenderAccount, 'id'> & { id: string | number }) | null
): string {
  if (!subject) return ''

  const nameParts = lead?.name ? lead.name.trim().split(/\s+/) : []
  const firstName = nameParts.length > 0 ? nameParts[0] : ''
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : ''

  const vars: Record<string, string> = {
    name: lead?.name || (lead ? '' : '[Lead Name]'),
    lead_name: lead?.name || (lead ? '' : '[Lead Name]'),
    first_name: firstName || (lead ? '' : '[First Name]'),
    last_name: lastName || (lead ? '' : '[Last Name]'),
    email: lead?.email || (lead ? '' : '[Lead Email]'),
    company: lead?.company || (lead ? '' : '[Company]'),
    title: lead?.title || (lead ? '' : '[Job Title]'),
    sender_name: sender?.name || (sender ? '' : '[Sender Name]'),
    sender_email: sender?.email || (sender ? '' : '[Sender Email]'),
  }

  return subject.replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (match, key) => {
    const lowerKey = key.toLowerCase()
    if (vars[lowerKey] !== undefined) {
      return vars[lowerKey]
    }
    return match
  })
}

export interface LiveProposalPreviewProps {
  lead: (Omit<Lead, 'id'> & { id: string | number }) | null
  sender: (Omit<SenderAccount, 'id'> & { id: string | number }) | null
  rawSubject: string
  rawBodyHtml: string
  cc?: string
  bcc?: string
  attachments?: File[]
  deadline?: string
  reminder?: string
  mode?: 'template' | 'write'
  templateId?: string | number
}

export default function LiveProposalPreview({
  lead,
  sender,
  rawSubject,
  rawBodyHtml,
  cc = '',
  bcc = '',
  attachments = [],
  deadline = '',
  reminder = '',
  mode = 'template',
  templateId = 0,
}: LiveProposalPreviewProps) {
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark')

  // Real-time populated dynamic preview values
  const populatedSubject = useMemo(
    () => renderSubjectVariables(rawSubject, lead, sender),
    [rawSubject, lead, sender]
  )

  const populatedBodyHtml = useMemo(
    () => renderBodyVariables(rawBodyHtml, lead, sender, { deadline, reminder }),
    [rawBodyHtml, lead, sender, deadline, reminder]
  )

  const isDark = themeMode === 'dark'

  return (
    <div className="surface p-5 border border-[#44403C] shadow-xl rounded-xl space-y-4 bg-[#292524] text-[#F5F5F4]">
      {/* Header with Title and Theme Toggle */}
      <div className="flex items-center justify-between gap-3 border-b border-[#44403C] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#F97316]/15 flex items-center justify-center text-[#F97316] shrink-0">
            <Eye size={18} />
          </div>
          <div>
            <h3 className="font-bold text-sm text-[#F5F5F4] flex items-center gap-1.5 leading-tight">
              Live Proposal Preview
            </h3>
            <p className="text-[11px] text-stone-400">
              Updates instantly as you select templates &amp; data
            </p>
          </div>
        </div>

        {/* Theme Toggle Switcher (Dark vs Light) */}
        <div className="flex bg-[#1C1917] rounded-lg p-0.5 border border-[#44403C] shrink-0">
          <button
            onClick={() => setThemeMode('dark')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md flex items-center gap-1 transition-all ${
              themeMode === 'dark'
                ? 'bg-[#F97316]/20 text-[#F97316]'
                : 'text-stone-400 hover:text-stone-200'
            }`}
            title="Dark Mode Email"
          >
            <Moon size={13} />
          </button>
          <button
            onClick={() => setThemeMode('light')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md flex items-center gap-1 transition-all ${
              themeMode === 'light'
                ? 'bg-[#F5F5F4] text-[#1C1917]'
                : 'text-stone-400 hover:text-stone-200'
            }`}
            title="Light Mode Email"
          >
            <Sun size={13} />
          </button>
        </div>
      </div>

      {/* Email Inbox Preview Card */}
      <div className="border border-[#44403C] rounded-xl overflow-hidden shadow-inner bg-[#1C1917]">
        {/* Email Envelope Header */}
        <div className="bg-[#292524]/70 p-3.5 border-b border-[#44403C] text-xs space-y-2 select-none">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-stone-400 font-medium shrink-0">
              <Mail size={13} className="text-[#F97316]" /> To:
            </div>
            <div className="text-right truncate font-medium text-[#F5F5F4]">
              {lead ? (
                <span>
                  <strong className="text-[#F5F5F4]">{lead.name}</strong> &lt;{lead.email}&gt;
                </span>
              ) : (
                <span className="text-amber-500 italic">[No Lead Selected]</span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-stone-400 font-medium shrink-0">
              <Building2 size={13} className="text-stone-400" /> From:
            </div>
            <div className="text-right truncate text-stone-400">
              {sender ? (
                <span>
                  {sender.name} &lt;{sender.email}&gt;
                </span>
              ) : (
                <span className="text-stone-500 italic">Default Sender</span>
              )}
            </div>
          </div>

          {(cc || bcc) && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#44403C]/60 text-[11px] text-stone-400">
              <span>{cc && `CC: ${cc}`}</span>
              <span>{bcc && `BCC: ${bcc}`}</span>
            </div>
          )}

          <div className="pt-1.5 border-t border-[#44403C]/60">
            <div className="text-[11px] text-stone-400 font-medium uppercase tracking-wider mb-0.5">
              Subject Line
            </div>
            <div className="font-semibold text-[#F5F5F4] text-sm leading-snug">
              {populatedSubject || (
                <span className="text-stone-500 italic font-normal">
                  (No subject line specified)
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Rendered Email Body iFrame container */}
        <div className={`min-h-[360px] max-h-[500px] transition-colors duration-300 relative ${isDark ? 'bg-[#1C1917]' : 'bg-white'}`}>
          {rawBodyHtml ? (
            <iframe
              key={`${lead?.id}-${sender?.id}-${templateId}-${mode}-${themeMode}`}
              srcDoc={`
                <!DOCTYPE html>
                <html>
                  <head>
                    <meta charset="utf-8" />
                    <style>
                      body {
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                        color: ${isDark ? '#F5F5F4' : '#2D3748'};
                        line-height: 1.6;
                        padding: 24px;
                        margin: 0;
                        background-color: ${isDark ? '#1C1917' : '#ffffff'};
                        font-size: 14px;
                      }
                      p { margin-top: 0; margin-bottom: 1.1em; }
                      h1, h2, h3 { color: ${isDark ? '#FFFFFF' : '#1A202C'}; margin-top: 1.2em; margin-bottom: 0.5em; font-weight: 700; }
                      h1 { font-size: 1.5em; }
                      h2 { font-size: 1.25em; }
                      strong { color: ${isDark ? '#F97316' : '#0F172A'}; font-weight: 700; }
                      a { color: ${isDark ? '#F97316' : '#2563EB'}; text-decoration: underline; }
                      ul, ol { margin-left: 20px; padding-left: 10px; margin-bottom: 1.1em; }
                      li { margin-bottom: 4px; }
                      table { border-collapse: collapse; width: 100%; margin-bottom: 1.1em; }
                      th, td { border: 1px solid ${isDark ? '#44403C' : '#E2E8F0'}; padding: 8px 12px; text-align: left; color: ${isDark ? '#F5F5F4' : '#2D3748'}; }
                      th { background-color: ${isDark ? '#292524' : '#F8FAFC'}; font-weight: 600; }
                    </style>
                  </head>
                  <body>
                    ${populatedBodyHtml}
                  </body>
                </html>
              `}
              className={`w-full h-[440px] border-none transition-colors duration-300 ${isDark ? 'bg-[#1C1917]' : 'bg-white'}`}
              sandbox="allow-same-origin allow-scripts"
              title="Live Proposal Email Preview"
            />
          ) : (
            <div className={`absolute inset-0 flex flex-col items-center justify-center p-6 text-center select-none ${isDark ? 'bg-[#1C1917] text-stone-400' : 'bg-white text-slate-500'}`}>
              <FileText size={36} className={isDark ? 'text-stone-600 mb-2' : 'text-slate-300 mb-2'} />
              <p className={`text-xs font-semibold ${isDark ? 'text-stone-300' : 'text-slate-700'}`}>
                No proposal template or content selected
              </p>
              <p className={`text-[11px] mt-1 max-w-xs ${isDark ? 'text-stone-500' : 'text-slate-400'}`}>
                Choose a proposal template from the left menu or write custom email content to see the live rendering here.
              </p>
            </div>
          )}
        </div>

        {/* Attachments preview list */}
        {attachments.length > 0 && (
          <div className="p-3 bg-[#292524]/50 border-t border-[#44403C] text-xs space-y-1.5">
            <div className="text-[11px] font-semibold text-stone-400 flex items-center gap-1">
              <Paperclip size={12} className="text-[#F97316]" /> Attached Files ({attachments.length}):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((f, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C1917] border border-[#44403C] text-[11px] font-medium text-[#F5F5F4] shadow-sm hover:border-[#F97316]/50 transition-colors"
                >
                  <Paperclip size={12} className="text-[#F97316]" />
                  <span>{f.name}</span>
                  <span className="text-stone-400 font-mono text-[10px]">({fmtSize(f.size)})</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Scheduling summary footer */}
        {(deadline || reminder) && (
          <div className="p-3 bg-[#F97316]/5 border-t border-[#44403C] text-[11px] text-stone-400 flex flex-wrap gap-4 items-center justify-between">
            {deadline && (
              <span className="flex items-center gap-1.5">
                <Clock size={13} className="text-[#F97316] shrink-0" /> Deadline:{' '}
                <strong className="text-[#F5F5F4] font-semibold">
                  {new Date(deadline).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </strong>
              </span>
            )}
            {reminder && (
              <span className="flex items-center gap-1.5">
                <Calendar size={13} className="text-[#F97316] shrink-0" /> Auto-reminder:{' '}
                <strong className="text-[#F5F5F4] font-semibold">
                  {new Date(reminder).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </strong>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
