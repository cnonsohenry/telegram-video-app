import React from 'react';
import { Text, Section } from '@react-email/components';
import AtelierEmailLayout, {
  ATELIER_PALETTE,
  FONT_SANS,
  FONT_MONO
} from './AtelierEmailLayout.jsx';

export default function VerificationEmail({
  recipientName = 'Member',
  code = '000000',
  expiresMinutes = 15
}) {
  return (
    <AtelierEmailLayout
      previewText={`${code} is your Naijahomemade verification code`}
      kicker="VERIFICATION CODE"
      heading="Confirm your email address"
      footerReason="You received this automated email because a verification code was requested for your account."
    >
      <Text style={bodyText}>
        Hi <strong style={{ color: ATELIER_PALETTE.ivory, fontWeight: '600' }}>{recipientName}</strong>,
      </Text>

      <Text style={bodyText}>
        Use the 6-digit verification code below to confirm this email address for your Naijahomemade account:
      </Text>

      <Section style={plaqueWrapper}>
        <div style={plaque}>
          <Text style={plaqueLabel}>ONE-TIME CODE</Text>
          <Text className="nhm-email-code" style={codeText}>
            {code}
          </Text>
          <Text style={codeExpiry}>
            Expires in {expiresMinutes} minutes · Do not share this code
          </Text>
        </div>
      </Section>

      <Text style={securityNote}>
        If you did not request this verification code, you can safely ignore this message.
      </Text>
    </AtelierEmailLayout>
  );
}

const bodyText = {
  fontFamily: FONT_SANS,
  fontSize: '14.5px',
  lineHeight: '23px',
  color: ATELIER_PALETTE.ink,
  margin: '0 0 14px 0'
};

const plaqueWrapper = {
  margin: '22px 0 18px 0'
};

const plaque = {
  backgroundColor: ATELIER_PALETTE.elevated,
  border: `1px solid ${ATELIER_PALETTE.champagneBorder}`,
  borderRadius: '10px',
  padding: '22px 18px',
  textAlign: 'center'
};

const plaqueLabel = {
  fontFamily: FONT_MONO,
  fontSize: '9.5px',
  fontWeight: '600',
  letterSpacing: '0.2em',
  textTransform: 'uppercase',
  color: ATELIER_PALETTE.muted,
  margin: '0 0 12px 0',
  lineHeight: '1'
};

const codeText = {
  fontFamily: FONT_MONO,
  fontSize: '34px',
  fontWeight: '700',
  letterSpacing: '10px',
  paddingLeft: '10px',
  color: ATELIER_PALETTE.champagne,
  margin: '0',
  lineHeight: '1.1'
};

const codeExpiry = {
  fontFamily: FONT_SANS,
  fontSize: '12px',
  fontWeight: '500',
  color: ATELIER_PALETTE.muted,
  margin: '14px 0 0 0',
  lineHeight: '1.4'
};

const securityNote = {
  fontFamily: FONT_SANS,
  fontSize: '12.5px',
  lineHeight: '19px',
  color: ATELIER_PALETTE.subtle,
  margin: '4px 0 0 0'
};
