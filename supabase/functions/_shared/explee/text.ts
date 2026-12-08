import { trimSpace } from '../pipeline/values.ts'

const QUOTED_REPLY_START =
  /(?:^|(?<=\n))(On [^\n]+(\n[^\n]+)?wrote:|From: [^\n]+|-{2,} ?Original Message ?-{2,}|>[^\n]*)[\t\n\f\r ]*(?=\n|$)/

export function stripQuotedReply(text: string): string {
  const match = QUOTED_REPLY_START.exec(text)
  return trimSpace(match ? text.slice(0, match.index) : text)
}

export function expleeLeadNote(hot: { campaign_id: number; why_hot: string }): string {
  let note = `Hot lead from Explee (campaign ${hot.campaign_id}).`
  const reply = stripQuotedReply(hot.why_hot)
  if (reply !== '') note += `\n\nTheir reply:\n${reply}`
  return note
}
