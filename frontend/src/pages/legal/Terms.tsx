import LegalPage, { A, List, Mail, OPERATOR, P, Section } from './LegalPage'

export default function Terms() {
  return (
    <LegalPage
      title="Terms of service"
      intro={
        <p>
          These terms are the agreement between you and {OPERATOR}, who runs Konex. By using Konex you agree to them. They
          also cover what&rsquo;s fair use of a tool that sends email from your account, so please read the part about
          sending.
        </p>
      }
    >
      <Section title="Who can use Konex">
        <P>
          You need to be at least 18, and someone who already uses Konex has to add you. Keep your password to yourself.
          You&rsquo;re responsible for what happens under your account, so tell us at <Mail /> if you think someone else
          has got into it.
        </P>
      </Section>

      <Section title="What Konex does">
        <P>
          Konex keeps your contacts and saved messages in one place and sends the emails you write from your own Gmail,
          a few at a time. It can also pass contacts between people on your team. We may improve, change or remove
          features over time. If we remove something you rely on, we&rsquo;ll try to give you notice.
        </P>
      </Section>

      <Section title="Your Gmail account">
        <P>
          When you connect Gmail, emails go out from your address and count towards Gmail&rsquo;s own daily limits. You
          still have to follow Google&rsquo;s rules for your account, including the{' '}
          <A href="https://support.google.com/mail/answer/7190">Gmail Program Policies</A>. Google can limit or suspend an
          account that breaks them, and that&rsquo;s between you and Google. You can disconnect Gmail at any time in
          Settings › Email accounts.
        </P>
      </Section>

      <Section title="Sending email fairly">
        <P>Konex is for writing to people you know or have a real reason to contact. When you use it:</P>
        <List>
          <li>Only email people you&rsquo;ve met, worked with, or have another genuine connection to.</li>
          <li>Don&rsquo;t use bought, rented or scraped lists of email addresses.</li>
          <li>Don&rsquo;t send newsletters, advertising blasts or other bulk marketing. Konex isn&rsquo;t built for it.</li>
          <li>If someone asks you to stop emailing them, stop, and remove them from your contacts.</li>
          <li>Don&rsquo;t pretend to be someone else, and don&rsquo;t send anything misleading, harassing or abusive.</li>
          <li>Don&rsquo;t send malware, phishing links, or anything illegal.</li>
          <li>Follow the email and privacy laws that apply to you and to the people you write to.</li>
        </List>
        <P>
          Also, don&rsquo;t try to get into other people&rsquo;s data, get around Konex&rsquo;s limits or security, or put an
          unreasonable load on the service.
        </P>
      </Section>

      <Section title="Your contacts and content">
        <P>
          Everything you add stays yours. You let us store and process it only so Konex can work for you, as described in
          our <A href="/privacy">privacy policy</A>. You&rsquo;re responsible for having the right to keep the contact
          details you add, to email those people, and to pass their details to a teammate.
        </P>
      </Section>

      <Section title="When things go wrong">
        <P>
          We work to keep Konex running well, but it&rsquo;s provided as it is, without promises that it will always be
          available or error-free. Gmail decides whether an email is accepted and delivered, so we can&rsquo;t guarantee
          that every email arrives.
        </P>
        <P>
          As far as the law allows, {OPERATOR} isn&rsquo;t liable for indirect or knock-on losses, such as lost business,
          lost data or a Gmail account being limited because of what was sent from it. Our total liability for any claim
          about Konex is limited to the amount you paid us for Konex in the 12 months before the claim, or ₹1,000,
          whichever is higher. Nothing here limits liability that can&rsquo;t be limited by law.
        </P>
      </Section>

      <Section title="Suspending or closing accounts">
        <P>
          We may suspend or close an account that breaks these terms or puts other people, their Gmail accounts or Konex at
          risk. Where it&rsquo;s reasonable, we&rsquo;ll tell you why first. You can stop using Konex whenever you like and
          ask us to delete your account at <Mail />.
        </P>
      </Section>

      <Section title="Changes to these terms">
        <P>
          If we change these terms, we&rsquo;ll update the date at the top. For important changes, we&rsquo;ll tell you in
          the app or by email before they take effect. If you keep using Konex after that, you&rsquo;re agreeing to the new
          terms.
        </P>
      </Section>

      <Section title="Governing law">
        <P>
          These terms are governed by the laws of India, and the courts of India have jurisdiction over any dispute about
          them.
        </P>
      </Section>

      <Section title="Contact">
        <P>
          Questions about these terms go to {OPERATOR} at <Mail />.
        </P>
      </Section>
    </LegalPage>
  )
}
