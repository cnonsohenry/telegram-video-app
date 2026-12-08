import React from 'react';
import {
  Html,
  Head,
  Body,
  Container,
  Text,
  Preview,
  Section,
  Img,
  Link,
  Hr
} from '@react-email/components';

export const ATELIER_BRAND = {
  prefix: 'Naija',
  suffix: 'homemade',
  logoUrl: 'https://naijahomemade.com/logo-120.png',
  siteUrl: 'https://naijahomemade.com',
  supportEmail: 'support@naijahomemade.com'
};

export const ATELIER_PALETTE = {
  canvas: '#09090b',
  surface: '#111215',
  elevated: '#18181b',
  pill: '#27272a',
  border: '#202229',
  hairline: '#1c1e24',
  accent: '#2dd4bf',
  accentSoft: '#14b8a6',
  accentBorder: '#163834',
  champagne: '#2dd4bf',
  champagneMuted: '#2dd4bf',
  champagneBorder: '#163834',
  ivory: '#f4f4f5',
  buttonBg: '#e4e4e7',
  ink: '#d4d4d8',
  muted: '#a1a1aa',
  subtle: '#71717a',
  faint: '#52525b'
};

export const FONT_SERIF = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const FONT_SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const FONT_MONO = "'SF Mono', ui-monospace, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

export default function AtelierEmailLayout({
  previewText = '',
  kicker = '',
  heading = null,
  footerReason = 'You received this transactional message regarding your account on Naijahomemade.',
  children
}) {
  const currentYear = new Date().getFullYear();

  return (
    <Html lang="en">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="color-scheme" content="dark" />
        <meta name="supported-color-schemes" content="dark" />
        <style>{`
          :root { color-scheme: dark; supported-color-schemes: dark; }
          @media only screen and (max-width: 600px) {
            .nhm-email-outer { padding: 14px 10px 28px 10px !important; }
            .nhm-email-card-cell { padding: 24px 18px !important; }
            .nhm-email-heading { font-size: 22px !important; }
            .nhm-email-code { font-size: 30px !important; letter-spacing: 8px !important; padding-left: 8px !important; }
          }
        `}</style>
      </Head>
      {previewText ? <Preview>{previewText}</Preview> : null}
      <Body style={styles.body}>
        <Container style={styles.outerContainer}>
          <table role="presentation" border="0" cellPadding="0" cellSpacing="0" width="100%">
            <tr>
              <td className="nhm-email-outer" style={styles.outerCell}>
                <table
                  role="presentation"
                  border="0"
                  cellPadding="0"
                  cellSpacing="0"
                  width="100%"
                  style={styles.cardTable}
                >
                  <tr>
                    <td className="nhm-email-card-cell" style={styles.cardCell}>
                      {/* BRAND HEADER LOCKUP */}
                      <Section style={styles.headerSection}>
                        <table role="presentation" border="0" cellPadding="0" cellSpacing="0" width="100%">
                          <tr>
                            <td style={{ verticalAlign: 'middle' }}>
                              <table role="presentation" border="0" cellPadding="0" cellSpacing="0">
                                <tr>
                                  <td style={{ verticalAlign: 'middle', paddingRight: '10px' }}>
                                    <Img
                                      src={ATELIER_BRAND.logoUrl}
                                      width="34"
                                      height="34"
                                      alt=""
                                      style={styles.logoImg}
                                    />
                                  </td>
                                  <td style={{ verticalAlign: 'middle' }}>
                                    <Link href={ATELIER_BRAND.siteUrl} style={styles.brandRowLink}>
                                      <span style={styles.wordmarkSans}>{ATELIER_BRAND.prefix}</span>
                                      <span style={styles.wordmarkSerif}>{ATELIER_BRAND.suffix}</span>
                                    </Link>
                                  </td>
                                </tr>
                              </table>
                            </td>
                          </tr>
                        </table>
                      </Section>

                      <Hr style={styles.hairline} />

                      {/* MAIN EDITORIAL CONTENT */}
                      <Section style={styles.contentSection}>
                        {kicker ? <Text style={styles.kickerText}>{kicker}</Text> : null}
                        {heading ? (
                          <Text className="nhm-email-heading" style={styles.headingText}>
                            {heading}
                          </Text>
                        ) : null}
                        {children}
                      </Section>

                      <Hr style={styles.hairline} />

                      {/* QUIET TRANSACTIONAL FOOTER */}
                      <Section style={styles.footerSection}>
                        <Text style={styles.footerLinksLine}>
                          <Link href={`${ATELIER_BRAND.siteUrl}/terms`} style={styles.footerLink}>Terms</Link>
                          <span style={styles.dot}> · </span>
                          <Link href={`${ATELIER_BRAND.siteUrl}/privacy`} style={styles.footerLink}>Privacy</Link>
                          <span style={styles.dot}> · </span>
                          <Link href={`mailto:${ATELIER_BRAND.supportEmail}`} style={styles.footerLink}>
                            {ATELIER_BRAND.supportEmail}
                          </Link>
                        </Text>

                        <Text style={styles.footerNote}>{footerReason}</Text>

                        <Text style={styles.copyright}>
                          © {currentYear} Naijahomemade. All rights reserved.
                        </Text>
                      </Section>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </Container>
      </Body>
    </Html>
  );
}

const styles = {
  body: {
    backgroundColor: ATELIER_PALETTE.canvas,
    margin: '0',
    padding: '0',
    fontFamily: FONT_SANS,
    color: ATELIER_PALETTE.ink,
    WebkitFontSmoothing: 'antialiased'
  },
  outerContainer: {
    margin: '0 auto',
    padding: '0',
    maxWidth: '556px',
    width: '100%'
  },
  outerCell: {
    padding: '28px 14px 42px 14px'
  },
  cardTable: {
    backgroundColor: ATELIER_PALETTE.surface,
    border: `1px solid ${ATELIER_PALETTE.border}`,
    borderRadius: '18px',
    borderCollapse: 'separate',
    borderSpacing: '0',
    width: '100%',
    overflow: 'hidden'
  },
  cardCell: {
    padding: '32px 28px',
    verticalAlign: 'top'
  },
  headerSection: {
    padding: '0 0 20px 0'
  },
  brandRowLink: {
    textDecoration: 'none',
    display: 'inline-block',
    lineHeight: '1'
  },
  logoImg: {
    width: '34px',
    height: '34px',
    borderRadius: '10px',
    border: `1px solid ${ATELIER_PALETTE.border}`,
    backgroundColor: ATELIER_PALETTE.canvas,
    display: 'block'
  },
  wordmarkSans: {
    fontFamily: FONT_SANS,
    fontSize: '18px',
    fontWeight: '700',
    letterSpacing: '-0.03em',
    color: ATELIER_PALETTE.ivory
  },
  wordmarkSerif: {
    fontFamily: FONT_SANS,
    fontStyle: 'normal',
    fontSize: '18px',
    fontWeight: '500',
    letterSpacing: '-0.02em',
    color: ATELIER_PALETTE.muted,
    marginLeft: '1px'
  },
  hairline: {
    borderColor: ATELIER_PALETTE.hairline,
    borderTopWidth: '1px',
    borderBottomWidth: '0px',
    margin: '0'
  },
  contentSection: {
    padding: '28px 0 26px 0'
  },
  kickerText: {
    fontFamily: FONT_MONO,
    fontSize: '10px',
    fontWeight: '600',
    letterSpacing: '0.18em',
    textTransform: 'uppercase',
    color: ATELIER_PALETTE.accent,
    margin: '0 0 10px 0',
    lineHeight: '1.2'
  },
  headingText: {
    fontFamily: FONT_SANS,
    fontSize: '23px',
    fontWeight: '700',
    color: ATELIER_PALETTE.ivory,
    letterSpacing: '-0.025em',
    lineHeight: '1.26',
    margin: '0 0 16px 0'
  },
  footerSection: {
    padding: '20px 0 0 0'
  },
  footerLinksLine: {
    margin: '0 0 10px 0',
    lineHeight: '22px'
  },
  footerLink: {
    color: ATELIER_PALETTE.muted,
    fontSize: '11.5px',
    textDecoration: 'none',
    fontWeight: '500',
    whiteSpace: 'nowrap'
  },
  dot: {
    color: ATELIER_PALETTE.faint,
    fontSize: '12px',
    padding: '0 4px'
  },
  footerNote: {
    fontSize: '11.5px',
    lineHeight: '18px',
    color: ATELIER_PALETTE.subtle,
    margin: '0 0 8px 0'
  },
  copyright: {
    fontFamily: FONT_MONO,
    fontSize: '10.5px',
    letterSpacing: '0.04em',
    color: ATELIER_PALETTE.faint,
    margin: '4px 0 0 0'
  }
};
