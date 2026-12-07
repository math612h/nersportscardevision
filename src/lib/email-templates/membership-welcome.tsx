import * as React from 'react'
import { Body, Container, Head, Heading, Hr, Html, Link, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

interface Props { name?: string; joinedAt?: string; validUntil?: string; statutesUrl?: string }

const MembershipWelcomeEmail = ({ name, joinedAt, validUntil, statutesUrl }: Props) => (
  <Html lang="da" dir="ltr">
    <Head />
    <Preview>Velkommen som medlem af LMU Danmark</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Velkommen som medlem af LMU Danmark</Heading>
        <Section>
          <Text style={text}>{name ? `Hej ${name},` : 'Hej,'}</Text>
          <Text style={text}>Tak for din indmeldelse. Dit kontingent på 150 kr. er modtaget, og du er nu medlem af foreningen LMU Danmark.</Text>
          <Text style={text}><strong>Indmeldt:</strong> {joinedAt || '–'}<br /><strong>Medlemskabet udløber:</strong> {validUntil || '–'}</Text>
          <Text style={text}>Medlemskabet gælder i 6 måneder og er <strong>ikke et abonnement</strong>. Det fornyes ikke automatisk – når det udløber, skal du selv forny ved at betale kontingent igen.</Text>
          {statutesUrl ? <Text style={text}>Du kan altid læse <Link href={statutesUrl} style={link}>foreningens vedtægter</Link>.</Text> : null}
          <Hr style={hr} />
          <Heading as="h2" style={h2}>Spørgsmål eller henvendelser til foreningen?</Heading>
          <Text style={text}>Har du spørgsmål til dit medlemskab, foreningens aktiviteter eller vedtægterne, er du altid velkommen til at række ud til bestyrelsen på vores Discord-server (LMU Danmark):</Text>
          <Text style={text}>
            • Thomas B. Andersen (Formand)<br />
            • Mathias Skov Nielsen (Næstformand &amp; Kasserer)<br />
            • Per Arildsoe (Bestyrelsesmedlem)<br />
            • Morten Faarup (Bestyrelsesmedlem)
          </Text>
          <Text style={text}>Du finder os alle på Discord, hvor du kan sende en privat besked eller skrive i foreningskanalerne.</Text>
          <Hr style={hr} />
          <Text style={signature}>Med venlig hilsen<br />LMU Danmark<br /><Link href="https://www.lmudanmark.dk" style={link}>www.lmudanmark.dk</Link></Text>
        </Section>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: MembershipWelcomeEmail,
  subject: 'Velkommen som medlem af LMU Danmark',
  displayName: 'Medlemskab: velkomst',
  previewData: { name: 'Jane', joinedAt: '7. december 2026', validUntil: '7. juni 2027', statutesUrl: 'https://www.lmudanmark.dk' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: 'Arial, sans-serif' }
const container = { padding: '24px 28px', maxWidth: '560px' }
const h1 = { fontSize: '22px', fontWeight: 'bold' as const, color: '#0b0b0b', margin: '0 0 16px' }
const h2 = { fontSize: '17px', fontWeight: 'bold' as const, color: '#0b0b0b', margin: '0 0 12px' }
const text = { fontSize: '15px', color: '#333333', lineHeight: '1.6', margin: '0 0 16px' }
const hr = { borderColor: '#e5e5e5', margin: '24px 0' }
const signature = { fontSize: '14px', color: '#555555', lineHeight: '1.6' }
const link = { color: '#c8102e', textDecoration: 'underline' }
