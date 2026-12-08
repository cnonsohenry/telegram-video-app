import React from 'react';
import { Text, Button, Section } from '@react-email/components';
import AtelierEmailLayout, {
  ATELIER_BRAND,
  ATELIER_PALETTE,
  FONT_SANS,
  FONT_MONO
} from './AtelierEmailLayout.jsx';

const ACCOUNT_STEPS = [
  {
    index: '01',
    title: 'Personalize Your Profile',
    description: 'Set your profile photo, bio, and feed preferences anytime in settings.'
  },
  {
    index: '02',
    title: 'Follow & Save Creators',
    description: 'Bookmark favorite posts and keep up with creators you follow.'
  },
  {
    index: '03',
    title: 'Verify Your Email Address',
    description: 'Confirm your email once in settings to enable comments, saves, and downloads.'
  }
];

export default function WelcomeEmail({ username = 'Member' }) {
  return (
    <AtelierEmailLayout
      previewText={`Your @${username} account on Naijahomemade is active and ready.`}
      kicker="ACCOUNT CONFIRMATION"
      heading={
        <>
          Welcome,{' '}
          <span style={{ color: ATELIER_PALETTE.champagne, fontStyle: 'italic' }}>
            {username}
          </span>
          .
        </>
      }
      footerReason="You received this automated confirmation because a new account was registered with this email address."
    >
      <Text style={bodyText}>
        Your account <strong style={{ color: ATELIER_PALETTE.ivory, fontWeight: '600' }}>@{username}</strong> has been created and is ready to use.
      </Text>

      <table
        role="presentation"
        border="0"
        cellPadding="0"
        cellSpacing="0"
        width="100%"
        style={highlightsTable}
      >
        {ACCOUNT_STEPS.map((item, idx) => (
          <tr key={item.index}>
            <td
              style={{
                ...highlightCell,
                borderTop: idx === 0 ? `1px solid ${ATELIER_PALETTE.hairline}` : 'none'
              }}
            >
              <table role="presentation" border="0" cellPadding="0" cellSpacing="0" width="100%">
                <tr>
                  <td width="30" style={indexCell}>
                    {item.index}
                  </td>
                  <td style={{ verticalAlign: 'top' }}>
                    <Text style={itemTitle}>{item.title}</Text>
                    <Text style={itemDesc}>{item.description}</Text>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        ))}
      </table>

      <Section style={{ textAlign: 'left', marginTop: '24px' }}>
        <Button href={ATELIER_BRAND.siteUrl} style={ctaButton}>
          Open Your Account
        </Button>
      </Section>
    </AtelierEmailLayout>
  );
}

const bodyText = {
  fontFamily: FONT_SANS,
  fontSize: '14.5px',
  lineHeight: '23px',
  color: ATELIER_PALETTE.ink,
  margin: '0 0 20px 0'
};

const highlightsTable = {
  width: '100%',
  margin: '0 0 4px 0'
};

const highlightCell = {
  padding: '13px 0',
  borderBottom: `1px solid ${ATELIER_PALETTE.hairline}`
};

const indexCell = {
  verticalAlign: 'top',
  paddingTop: '2px',
  fontFamily: FONT_MONO,
  fontSize: '10.5px',
  fontWeight: '600',
  letterSpacing: '0.1em',
  color: ATELIER_PALETTE.champagne
};

const itemTitle = {
  fontFamily: FONT_SANS,
  fontSize: '13.5px',
  fontWeight: '600',
  color: ATELIER_PALETTE.ivory,
  margin: '0 0 3px 0',
  lineHeight: '1.3'
};

const itemDesc = {
  fontFamily: FONT_SANS,
  fontSize: '13px',
  color: ATELIER_PALETTE.muted,
  margin: '0',
  lineHeight: '1.45'
};

const ctaButton = {
  backgroundColor: ATELIER_PALETTE.ivory,
  color: ATELIER_PALETTE.canvas,
  fontFamily: FONT_SANS,
  fontSize: '13.5px',
  fontWeight: '700',
  textDecoration: 'none',
  padding: '12px 28px',
  borderRadius: '9999px',
  letterSpacing: '0.01em',
  display: 'inline-block'
};
