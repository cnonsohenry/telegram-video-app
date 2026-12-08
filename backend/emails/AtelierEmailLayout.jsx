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
  surface: '#111114',
  elevated: '#17171b',
  border: '#242429',
  hairline: '#1e1e24',
  champagne: '#e6d5b8',
  champagneMuted: '#cbb999',
  champagneBorder: '#3c3429',
  ivory: '#f2efe9',
  ink: '#d6d3cc',
  muted: '#8a877f',
  subtle: '#64615b'
};

export const FONT_SERIF = "Georgia, 'Times New Roman', Times, serif";
export const FONT_SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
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
    borderRadius: '14px',
    borderCollapse: 'separate',
    borderSpacing: '0',
    width: '100%',
    overflow: 'hidden'
  },
  cardCell: {
    padding: '30px 28px',
    verticalAlign: 'top'
  },
  headerSection: {
    padding: '0 0 18px 0'
  },
  brandRowLink: {
    textDecoration: 'none',
    display: 'inline-block',
    lineHeight: '1'
  },
  logoImg: {
    width: '34px',
    height: '34px',
    borderRadius: '8px',
    border: '1px solid #2c2720',
    backgroundColor: ATELIER_PALETTE.canvas,
    display: 'block'
  },
  wordmarkSans: {
    fontFamily: FONT_SANS,
    fontSize: '19px',
    fontWeight: '700',
    letterSpacing: '-0.03em',
    color: ATELIER_PALETTE.ivory
  },
  wordmarkSerif: {
    fontFamily: FONT_SERIF,
    fontStyle: 'italic',
    fontSize: '20.5px',
    fontWeight: '400',
    letterSpacing: '-0.01em',
    color: ATELIER_PALETTE.champagne,
    marginLeft: '1px'
  },
  hairline: {
    borderColor: ATELIER_PALETTE.hairline,
    borderTopWidth: '1px',
    borderBottomWidth: '0px',
    margin: '0'
  },
  contentSection: {
    padding: '26px 0 24px 0'
  },
  kickerText: {
    fontFamily: FONT_MONO,
    fontSize: '10px',
    fontWeight: '600',
    letterSpacing: '0.2em',
    textTransform: 'uppercase',
    color: ATELIER_PALETTE.champagneMuted,
    margin: '0 0 10px 0',
    lineHeight: '1.2'
  },
  headingText: {
    fontFamily: FONT_SERIF,
    fontSize: '25px',
    fontWeight: '400',
    color: ATELIER_PALETTE.ivory,
    letterSpacing: '-0.01em',
    lineHeight: '1.24',
    margin: '0 0 18px 0'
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
    color: '#3f3f46',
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
    color: '#524f4a',
    margin: '4px 0 0 0'
  }
};
