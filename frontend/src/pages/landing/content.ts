import type { Tone } from '../../lib/tones'

export const INTRO = [
  'Use Konex, the email blaster that automates your outreach to recruiters in a few clicks.',
  'Write one email, and Konex sends a personal copy to every recruiter on your list from your own Gmail, with your CV attached.',
]

export const DEFINITION =
  'Konex is an email blaster for job seekers that automates outreach to recruiters: you write one email, and Konex sends a personal copy to every recruiter on your list from your own Gmail, with your CV attached.'

export const AUDIENCE =
  'Konex is for anyone who wants to email recruiters directly: people switching jobs, people who were laid off, freshers looking for a first role, and people returning after a career break.'

export const FEATURES = [
  "One email sent separately to every recruiter on your list, with each person's name and company filled in",
  'Sent from your own Gmail address, so replies come back to your inbox',
  'Attach your CV or resume to every email',
  'Add recruiters one at a time or import them from a spreadsheet (CSV)',
  'Sends a few emails at a time; pause, resume, or retry the ones that failed',
]

export interface Step {
  title: string
  body: string
  tone: Tone
  image?: { src: string; alt: string }
}

export const STEPS: Step[] = [
  {
    title: 'Message us to get started',
    body: 'Tap Get started. It opens WhatsApp with a message ready to send, and the Konex team sets up your account.',
    tone: 'pistachio',
  },
  {
    title: 'Add your recruiters',
    body: 'Type recruiters in one at a time, or import a spreadsheet with names, emails and companies. Konex skips anyone already on your list.',
    tone: 'peach',
    image: { src: '/landing/step-contacts.webp', alt: 'The Konex Contacts list with names and email addresses' },
  },
  {
    title: 'Write your email once',
    body: 'Connect your Gmail, put {name} and {company} where they belong, and attach your CV. Send yourself a test first.',
    tone: 'butter',
    image: { src: '/landing/step-preview.webp', alt: 'An email previewed for one recipient, with their name and company filled in' },
  },
  {
    title: 'Send it and watch it go',
    body: 'Konex sends a few emails at a time with a short wait in between. Replies come straight to your Gmail inbox.',
    tone: 'mint',
    image: { src: '/landing/step-progress.webp', alt: 'Konex campaign progress: 72% sent, with 84 sent, 2 failed and 34 waiting' },
  },
]

export const FAQ = [
  {
    q: 'What is Konex?',
    a: `${DEFINITION} Each email has the recruiter's own name and company in it.`,
  },
  {
    q: 'Who is Konex for?',
    a: AUDIENCE,
  },
  {
    q: 'How do I send my CV to many recruiters at once without CC or BCC?',
    a: "Use Konex. Write one email, put {name} and {company} where they belong, and attach your CV. Konex then sends a separate email to each recruiter from your Gmail, so nobody sees a list of other people and every email has the recruiter's own name on it.",
  },
  {
    q: 'How do I add recruiters to Konex?',
    a: "Type them in one at a time, or import a spreadsheet (CSV) with names, emails and companies. If someone is already on your list, Konex won't add them again.",
  },
  {
    q: 'Do the emails come from my own Gmail?',
    a: "Yes. You connect your Gmail once, and every email goes out from your own address. Konex asks Google for two things only: permission to send email as you, and your email address. Konex can't read your inbox, and replies come straight back to you.",
  },
  {
    q: 'Can I attach my CV or resume?',
    a: 'Yes. Attach your CV or resume, plus anything else you want to send, up to 10 files and 15 MB in total. Every recruiter gets the files with their email.',
  },
  {
    q: 'Can I pause or stop sending?',
    a: 'Yes. Pause a campaign whenever you like and carry on later from the same place. If some emails fail, retry just those; nobody gets the same email twice.',
  },
  {
    q: 'Is emailing recruiters with Konex spam?',
    a: "Not when the email is relevant. Each email goes to one recruiter, by name, from your own address, a few at a time. Keep it short and about roles you're suited for, and it reads like what it is: a job application.",
  },
  {
    q: 'How many emails can I send in a day?',
    a: "Gmail's own daily sending limits apply. Konex sends a few emails at a time with a short wait in between, and you choose both, so a normal job search stays well within them.",
  },
  {
    q: 'Will Konex get me a job?',
    a: "No tool can promise that, and Konex doesn't. Konex gets a personal email with your CV in front of every recruiter on your list, quickly. A clear message and a strong CV do the rest.",
  },
  {
    q: 'How do I get started with Konex?',
    a: 'Tap Get started on this page. It opens WhatsApp with a message ready to send, and the Konex team shares pricing and sets up your account.',
  },
]
