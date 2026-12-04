'use client';

import { useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Card, { CardTitle, CardDescription } from '@/components/ui/Card';
import { CRM_EMAIL_RE } from '@/lib/crmRules';

/**
 * The first step of the apply form: email (verified with a 6-digit code sent
 * by email) and mobile number (a contact field the CRM needs; no OTP).
 * On success the parent gets the signed token POST /api/applications requires.
 */
interface ContactVerificationProps {
  /** The org of the apply link (multi-org P5); absent = the default org. */
  orgSlug?: string;
  email: string;
  phoneNumber: string;
  onEmailChange: (email: string) => void;
  onPhoneChange: (phone: string) => void;
  onVerified: (token: string, email: string) => void;
  /** Shown above the form, e.g. why the applicant was sent back here. */
  notice?: string;
}

const PHONE_RE = /^[6-9]\d{9}$/;

export default function ContactVerification({
  email, phoneNumber, onEmailChange, onPhoneChange, onVerified, notice, orgSlug,
}: ContactVerificationProps) {
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; phone?: string; otp?: string }>({});
  const [message, setMessage] = useState('');
  const [resendIn, setResendIn] = useState(0);

  // Counts down the wait before another code may be requested.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendCode = async () => {
    const next: typeof errors = {};
    if (!CRM_EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address (e.g. name@example.com)';
    if (!PHONE_RE.test(phoneNumber)) next.phone = 'Enter a valid 10-digit mobile number';
    setErrors(next);
    if (Object.keys(next).length) return;

    setLoading(true);
    setMessage('');
    try {
      const response = await fetch('/api/otp/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), ...(orgSlug ? { orgSlug } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (typeof data.retryAfterSeconds === 'number') setResendIn(data.retryAfterSeconds);
      if (response.ok) {
        setStep('otp');
        setOtp('');
        setMessage(data.message || 'We have emailed you a 6-digit code.');
        setResendIn(data.resendAfterSeconds ?? 60);
      } else if (data.code === 'RESEND_TOO_SOON' && step === 'otp') {
        setErrors({ otp: data.error });
      } else {
        setErrors({ email: data.error || 'Could not send the code. Please try again.' });
      }
    } catch {
      setErrors({ email: 'Could not send the code. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setErrors({ otp: 'Enter the 6-digit code from the email' });
      return;
    }
    setLoading(true);
    setErrors({});
    try {
      const response = await fetch('/api/otp/email/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), otp, ...(orgSlug ? { orgSlug } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.token) {
        onVerified(data.token, data.email || email.trim());
        return;
      }
      setErrors({ otp: data.error || 'Incorrect code' });
      // This code is used up (too many tries, or expired): a new one is needed.
      if (data.code === 'TOO_MANY_ATTEMPTS' || data.code === 'CODE_EXPIRED') {
        setOtp('');
        setResendIn(0);
      }
    } catch {
      setErrors({ otp: 'Could not check the code. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="max-w-md mx-auto">
      <div className="text-center mb-6">
        <div className="w-16 h-16 bg-[#223265]/8 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg className="w-8 h-8 text-[#223265]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
        </div>
        <CardTitle>Verify Your Email</CardTitle>
        <CardDescription>
          {step === 'details'
            ? 'Enter your email and mobile number. We will email you a 6-digit code.'
            : `Enter the 6-digit code sent to ${email.trim()}`}
        </CardDescription>
      </div>

      {notice && step === 'details' && (
        <p className="text-sm text-amber-700 bg-amber-50 rounded-md p-3 mb-4 text-center">{notice}</p>
      )}

      {step === 'details' ? (
        <div className="space-y-4">
          <Input
            label="Email Address"
            type="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => { onEmailChange(e.target.value); setErrors((p) => ({ ...p, email: undefined })); }}
            error={errors.email}
            autoComplete="email"
            required
          />
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Mobile Number<span className="text-red-500 ml-1" aria-hidden="true">*</span>
            </label>
            <div className="flex gap-2">
              <div className="w-20">
                <Input value="+91" disabled className="text-center" aria-label="Country code" />
              </div>
              <div className="flex-1">
                <Input
                  type="tel"
                  placeholder="10-digit mobile number"
                  value={phoneNumber}
                  onChange={(e) => {
                    onPhoneChange(e.target.value.replace(/\D/g, '').slice(0, 10));
                    setErrors((p) => ({ ...p, phone: undefined }));
                  }}
                  error={errors.phone}
                  maxLength={10}
                  aria-label="Mobile number"
                />
              </div>
            </div>
          </div>
          <Button onClick={sendCode} loading={loading} fullWidth size="lg" disabled={resendIn > 0}>
            {resendIn > 0 ? `Send code (wait ${resendIn}s)` : 'Send code'}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-center text-sm text-slate-500 mb-4">
            Code sent to {email.trim()}
            <button
              onClick={() => { setStep('details'); setOtp(''); setErrors({}); setMessage(''); }}
              className="text-[#223265] hover:text-[#31437F] hover:underline ml-2 font-medium transition-colors"
            >
              Change
            </button>
          </div>
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Enter 6-digit code"
            value={otp}
            onChange={(e) => { setOtp(e.target.value.replace(/\D/g, '').slice(0, 6)); setErrors({}); }}
            error={errors.otp}
            maxLength={6}
            className="text-center text-2xl tracking-widest"
            aria-label="Verification code"
          />
          {message && !errors.otp && (
            <p className="text-sm text-emerald-600 text-center font-medium">{message}</p>
          )}
          <Button onClick={verifyCode} loading={loading} fullWidth size="lg">
            Verify
          </Button>
          <button
            onClick={sendCode}
            className="w-full text-sm text-[#223265] hover:text-[#31437F] hover:underline font-medium transition-colors disabled:text-slate-400 disabled:no-underline"
            disabled={loading || resendIn > 0}
          >
            {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
          </button>
        </div>
      )}

      <p className="text-xs text-slate-400 text-center mt-5">
        The code is valid for 10 minutes. Check your spam folder if it does not arrive.
      </p>
    </Card>
  );
}
