export const CAMPAIGN_SKILL_NAME = 'campaign-manager'
export const EMAIL_SKILL_NAME = 'email-writer'

export function companyReference(hasKnowledge: boolean): string {
  return hasKnowledge ? 'the company described in the BUSINESS KNOWLEDGE' : 'the company'
}

export function businessKnowledgeBlock(knowledge: string): string {
  return knowledge === '' ? '' : `\n\n=== BUSINESS KNOWLEDGE ===\n${knowledge}\n=== END BUSINESS KNOWLEDGE ===`
}

export const CAMPAIGN_SKILL_HINT =
  `\n\nUse the ${CAMPAIGN_SKILL_NAME} skill: read its SKILL.md and the reference files it points to; they hold the BUSINESS KNOWLEDGE and platform playbooks. Return only the JSON object described above.`

export const EMAIL_SKILL_HINT = '\n\nUse your email writer skill: read its knowledge file before writing.'
