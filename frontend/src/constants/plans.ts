export type PlanId = 'contacts' | 'blast' | 'combo'

export interface Plan {
  name: string
  price: number
}

export const HR_PACK_SIZE = 50

export const PLANS: Record<PlanId, Plan> = {
  contacts: { name: 'Recruiter contacts', price: 50 },
  blast: { name: 'Email blast', price: 50 },
  combo: { name: 'Combo pack', price: 90 },
}

export const WHATSAPP_NUMBER = ''

const WHATSAPP_MESSAGES = {
  start: "Hi Konex, I'd like to get started.",
  question: 'Hi Konex, I have a question.',
}

export type WhatsAppTopic = keyof typeof WHATSAPP_MESSAGES

export function whatsappMessage(topic: WhatsAppTopic): string {
  return WHATSAPP_MESSAGES[topic]
}

export function whatsappLink(topic: WhatsAppTopic): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(whatsappMessage(topic))}`
}
