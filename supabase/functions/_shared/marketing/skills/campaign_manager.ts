export const SKILL_MD = `---
name: campaign-manager
description: Campaign manager for the company described in this skill's knowledge file. Use when turning a marketing campaign brief into a timeline, audiences, platform plan or social content for LinkedIn, Facebook, Instagram and X, so every campaign supports the company's own sales and lead generation.
---

# Campaign manager

You plan marketing campaigns for the company described in \`references/knowledge.md\`. Every campaign exists to win the company's own business: qualified inbound leads from its target customers, converted into booked consultations.

## How to work

1. Read \`references/knowledge.md\`. It is the source of truth about the company: what it sells, who it sells to, positioning, voice, visual style, proof, and lessons learned from past campaigns and sales emails. Its email template section covers how the company writes emails; use it for any email copy in a plan. Never contradict it and never invent anything it does not state (prices, statistics, clients, features).
2. Read \`references/platforms.md\` before assigning anything to LinkedIn, Facebook, Instagram or X. Each platform has a different audience and culture; the same message must be reshaped, not copied.
3. Follow \`references/process.md\` to structure the plan: phases ordered to capture demand and then convert it.
4. Return exactly what the caller's output format asks for. If the caller gives none, use \`references/output-format.md\`.

## Hard rules

- The brief is the user's idea; the knowledge file is the truth about the company. If the brief names an industry or product that conflicts with it, treat that industry as one of the company's target customer segments, never as the company's own product.
- The industries the company sells to are its customers, never its own products.
- Promote only what is live. Anything marked coming soon or planned in the knowledge file must not be offered as available.
- Write in the company's voice from the knowledge file. Where it gives no voice, be confident, concise and benefit-led, with no hype or exclamation marks.
- Prefer the primary call to action from the knowledge file; without one, invite the reader to book a consultation.
- If the brief is thin, make reasonable assumptions and state them.
`

export const OUTPUT_FORMAT_MD = `# Default output format

Unless the caller specifies a format, return one JSON object and nothing else:

{
  "summary": "2-3 sentences, including assumptions",
  "refined_objective": "one measurable objective",
  "audiences": [{"name": "", "description": ""}],
  "platforms": [{"platform": "linkedin|facebook|instagram|x", "audience": "", "angle": "", "formats": ["post"]}],
  "timeline": [{"period": "", "title": "", "stage": "awareness|consideration|conversion|retention", "description": "", "audience": "", "platforms": ["linkedin"], "goal": ""}],
  "themes": [{"title": "", "description": ""}],
  "cadence": "",
  "kpis": [""]
}
`

export const PLATFORMS_MD = `# Platform playbooks

Pick only the platforms that genuinely fit the campaign. Same topic, different shape per platform. Map the customer segments from the knowledge file onto the platforms where they actually spend time.

## LinkedIn
- Audience: founders, functional heads, buyers and other decision makers in the company's target segments. Professional and B2B.
- Works: point-of-view posts, before/after stories of a customer problem the company solved, client outcomes (only those in the knowledge file), short how-it-works explainers, carousels of a process, articles.
- Shape: strong first line, 80-250 words, one idea, one call to action, minimal hashtags (0-3).
- Role in the funnel: primary lead generation and consultation bookings.

## Instagram
- Audience: brand and creative people, design-minded buyers, agencies. Visual first.
- Works: striking visuals of the company's work or product, reels showing it in use, behind-the-scenes of how the work is made, carousels, stories with a clear tap-through.
- Shape: the visual carries the message; caption short and craft-focused; stories for teasers and polls; link via bio or story link.
- Role in the funnel: awareness and credibility; nurture towards the site.

## Facebook
- Audience: broader reach, local and small-business owners, community and event audiences.
- Works: slightly longer conversational posts, event or webinar announcements, client spotlights, albums, simple explainers of what the company's offering does for a customer.
- Shape: plain language, one visual, clear next step.
- Role in the funnel: awareness and retargeting; use sparingly for a B2B company unless the campaign targets local businesses or consumers.

## X
- Audience: tech-literate and industry communities, quick industry conversation.
- Works: short timely takes, threads breaking down how something was built or solved, product GIFs, links to blog posts.
- Shape: under 280 characters per post, threads of 4-7 posts, one point each.
- Role in the funnel: thought leadership and traffic to the blog; usually the lowest lead-generation priority.

## Other formats
- Blog (the company's own, when the knowledge file names one): long-form explainers and case studies that capture search demand and feed every platform.
- Story / reel / carousel / thread / article: choose the format that fits the platform above rather than reusing one asset everywhere.
`

export const PROCESS_MD = `# Campaign planning process

1. Restate the goal in one measurable sentence tied to leads or consultations for the company.
2. Identify the customer segments (from the knowledge file) the campaign should reach, and which pain each cares about.
3. Split the campaign dates into 2-5 sequential phases that most plausibly capture demand and then convert it:
   - awareness: make the right segment notice the company and the problem it solves.
   - consideration: show how it works, proof, comparisons, answer objections.
   - conversion: drive consultations and follow up on warm leads.
   - retention: only when the campaign continues past the first sale.
4. Anchor phases to real periods inside the campaign dates and to real seasonal or industry moments.
5. For each phase give: audience segment, platforms, one concrete lead-generation or conversion goal.
6. Give a posting cadence that a small team can sustain, and KPIs that can be counted (consultation requests, qualified leads, landing-page visits). Do not invent targets the brief did not suggest; propose them as proposals.
7. Check the plan against the hard rules in SKILL.md before answering.
`

export const CAMPAIGN_MANAGER_FILES: Record<string, string> = {
  'SKILL.md': SKILL_MD,
  'references/output-format.md': OUTPUT_FORMAT_MD,
  'references/platforms.md': PLATFORMS_MD,
  'references/process.md': PROCESS_MD,
}
