import LegalPage, { A, List, Mail, OPERATOR, P, Section } from './LegalPage'

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={
        <p>
          Konex helps you keep in touch with people you know by writing to them from your own Gmail. This page explains what
          Konex stores, what it does with your Google account, and how to get your data deleted. Konex is run by {OPERATOR}.
          If anything here is unclear, email <Mail />.
        </p>
      }
    >
      <Section title="What Konex stores">
        <P>We only keep what Konex needs to work:</P>
        <List>
          <li>
            <b>Your account.</b> Your name, email address and username. Your password is handled by our sign-in provider and
            stored only in hashed form, so nobody can read it, us included.
          </li>
          <li>
            <b>What you add.</b> Your contacts (name, email, phone number and company), saved messages, campaigns, files you
            attach, and any note you write when you pass contacts to a teammate.
          </li>
          <li>
            <b>Sending history.</b> For each email Konex sends for you: who it went to, when, and whether it was delivered or
            failed, including the error Gmail gave back.
          </li>
          <li>
            <b>Your Google connection.</b> If you connect Gmail, we store your Google account&rsquo;s email address and an access
            key (a refresh token) that lets Konex send email as you. More on this below.
          </li>
          <li>
            <b>On your device.</b> Your browser keeps you signed in and keeps a copy of the app so it opens quickly. Konex
            doesn&rsquo;t use advertising or analytics trackers.
          </li>
          <li>
            <b>Server logs.</b> Our hosting providers keep short-lived technical logs, such as IP addresses and request times,
            to keep the service secure and fix problems.
          </li>
        </List>
      </Section>

      <Section title="Your Google account and Gmail">
        <P>When you connect Gmail in Settings, Konex asks Google for two things and nothing more:</P>
        <List>
          <li>
            <b>Send email on your behalf</b> (<code className="text-[0.92em]">gmail.send</code>). Used only to send the emails you
            write, to the contacts you pick, when you start a campaign or send yourself a test.
          </li>
          <li>
            <b>See your email address</b> (<code className="text-[0.92em]">email</code> and{' '}
            <code className="text-[0.92em]">openid</code>). Used to show which account you&rsquo;re sending from and to put
            your address in the From line.
          </li>
        </List>
        <P>
          Konex can&rsquo;t read your inbox. It never asks for permission to see, search, change or delete your emails,
          labels or settings, so it never has access to them.
        </P>
        <P>What we don&rsquo;t do with your Google data:</P>
        <List>
          <li>We don&rsquo;t sell it or share it with advertisers or data brokers.</li>
          <li>We don&rsquo;t use it for advertising, and we don&rsquo;t use it to train AI or machine learning models.</li>
          <li>We don&rsquo;t use it to decide anything about you, such as creditworthiness or lending.</li>
          <li>
            Nobody at {OPERATOR} reads it, unless you ask us to for help with a specific problem, it&rsquo;s needed to
            investigate abuse or a security issue, or the law requires it.
          </li>
        </List>
        <P>
          Konex&rsquo;s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
          <A href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</A>,
          including the Limited Use requirements. That includes the{' '}
          <A href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy">
            Google Workspace API user data policy
          </A>{' '}
          that applies to Gmail.
        </P>
      </Section>

      <Section title="How we use the rest">
        <P>
          We use your information to run Konex for you: keeping your contacts and messages, sending the emails you ask for,
          showing how a campaign is going, letting you pass contacts to teammates, and keeping the service secure. We
          don&rsquo;t send you marketing emails and we don&rsquo;t sell any of your data.
        </P>
      </Section>

      <Section title="Who else sees it">
        <List>
          <li>
            <b>The people you email</b> receive your message, your name and email address, and any files you attached.
          </li>
          <li>
            <b>Your teammates.</b> Other people using Konex can see your name and email address in the People list. If you
            send someone contacts, they see those contacts and your note, and nothing else of yours.
          </li>
          <li>
            <b>Service providers</b> who run parts of Konex for us, only to provide their service:{' '}
            <A href="https://supabase.com/privacy">Supabase</A> (database, file storage, sign-in and server code, hosted in
            Sydney, Australia), <A href="https://vercel.com/legal/privacy-policy">Vercel</A> (hosts the website) and{' '}
            <A href="https://policies.google.com/privacy">Google</A> (sends your emails through the Gmail API, and serves the
            fonts this site uses).
          </li>
          <li>
            <b>The authorities</b>, if the law requires it. We&rsquo;ll tell you first when we&rsquo;re allowed to.
          </li>
        </List>
        <P>Nobody else. Each person&rsquo;s contacts, messages and campaigns are private to them.</P>
      </Section>

      <Section title="Keeping it safe">
        <P>
          Everything travels over HTTPS and is encrypted at rest by our database provider. Your Google access key stays on
          our servers and is never sent to your browser. Attached files are kept in private storage that only your account
          can reach. Access to our systems is limited to the people who run Konex. No system is perfectly secure, but we
          take reasonable care and will tell you promptly if something goes wrong that affects your data.
        </P>
      </Section>

      <Section title="How long we keep things, and deleting them">
        <List>
          <li>We keep your data while your account is open.</li>
          <li>
            Contacts, saved messages and campaigns you delete in the app are removed straight away. Attached files that no
            saved message or campaign uses any more are deleted within two days.
          </li>
          <li>
            <b>To disconnect Gmail</b>, go to Settings › Email accounts and choose Remove. Konex deletes its access key and
            asks Google to cancel Konex&rsquo;s access. You can also remove Konex at any time from your{' '}
            <A href="https://myaccount.google.com/connections">Google account&rsquo;s third-party connections</A>. After that,
            Konex can no longer send email from that account.
          </li>
          <li>
            <b>To delete your whole account</b> and everything in it, email <Mail /> from the address you use with Konex. We
            delete it within 30 days, apart from anything the law requires us to keep. Copies in our provider&rsquo;s backups
            are overwritten within a further 30 days.
          </li>
        </List>
      </Section>

      <Section title="Your rights">
        <P>
          You can ask to see the personal data we hold about you, correct it, get a copy, or have it deleted. You can withdraw
          your consent to the Google connection at any time by disconnecting Gmail as described above. If you&rsquo;re in
          India, you also have the rights given by the Digital Personal Data Protection Act, 2023, including the right to
          nominate someone to act for you and to raise a grievance. Email <Mail /> for any of these. We&rsquo;ll reply
          within 30 days.
        </P>
      </Section>

      <Section title="Children">
        <P>Konex is meant for adults. You must be 18 or older to use it, and we don&rsquo;t knowingly hold data about children.</P>
      </Section>

      <Section title="Where your data is kept">
        <P>
          Konex&rsquo;s database and files are stored in Australia. Our providers may handle data in other countries to run
          their services. Wherever it&rsquo;s processed, this policy still applies.
        </P>
      </Section>

      <Section title="Changes to this policy">
        <P>
          If we change this policy, we&rsquo;ll update the date at the top. If a change affects how we use your Google data or
          anything else important, we&rsquo;ll tell you in the app or by email before it takes effect.
        </P>
      </Section>

      <Section title="Contact">
        <P>
          Questions, requests or complaints about privacy go to {OPERATOR} at <Mail />. This address is also our contact for
          grievances under Indian data protection law.
        </P>
      </Section>
    </LegalPage>
  )
}
