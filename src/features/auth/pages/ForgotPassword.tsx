import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, CheckCircle } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits, type AppMessageKey } from '@/shared/i18n/messages';
import {
  EmailCodeError,
  normalizeEmailCodeInput,
  requestEmailCode,
  resetPasswordWithToken,
  verifyEmailCode,
} from '../services/emailCodeService';

type Step = 'email' | 'code' | 'password' | 'done';

const mapRequestError = (error: unknown): AppMessageKey => {
  if (error instanceof EmailCodeError) {
    if (error.code === 'RATE_LIMITED' || error.code === 'COOLDOWN') return 'auth.verify.tooMany';
  }
  return 'auth.code.sendFailed';
};

const mapVerifyError = (error: unknown): AppMessageKey => {
  if (error instanceof EmailCodeError) {
    if (error.code === 'EXPIRED') return 'auth.code.expired';
    if (error.code === 'TOO_MANY_ATTEMPTS') return 'auth.code.tooMany';
    if (error.code === 'INVALID_CODE') return 'auth.code.invalid';
  }
  return 'auth.code.verifyFailed';
};

const ForgotPassword: React.FC = () => {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; key: AppMessageKey } | null>(null);
  const [availableAt, setAvailableAt] = useState(0);
  const [now, setNow] = useState(Date.now);

  const secondsLeft = useMemo(
    () => Math.max(0, Math.ceil((availableAt - now) / 1000)),
    [availableAt, now]
  );

  useEffect(() => {
    if (!availableAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [availableAt]);

  const sendCode = async () => {
    const inputEmail = email.trim();
    if (!inputEmail) {
      setMessage({ type: 'error', key: 'auth.forgot.emailRequired' });
      return;
    }

    setIsLoading(true);
    setMessage(null);
    try {
      const result = await requestEmailCode(inputEmail, 'password_reset');
      setAvailableAt(Date.now() + result.resendAfter * 1000);
      setNow(Date.now());
      setStep('code');
    } catch (error) {
      setMessage({ type: 'error', key: mapRequestError(error) });
    } finally {
      setIsLoading(false);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      setMessage({ type: 'error', key: 'auth.code.codeRequired' });
      return;
    }

    setIsLoading(true);
    setMessage(null);
    try {
      const result = await verifyEmailCode(email, 'password_reset', code);
      if (!result.resetToken) throw new EmailCodeError(400, 'INVALID_RESET_TOKEN');
      setResetToken(result.resetToken);
      setStep('password');
      setMessage(null);
    } catch (error) {
      setMessage({ type: 'error', key: mapVerifyError(error) });
    } finally {
      setIsLoading(false);
    }
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setMessage({ type: 'error', key: 'auth.forgot.passwordTooShort' });
      return;
    }
    if (password !== confirmPassword) {
      setMessage({ type: 'error', key: 'auth.forgot.passwordMismatch' });
      return;
    }

    setIsLoading(true);
    setMessage(null);
    try {
      await resetPasswordWithToken(resetToken, password);
      setStep('done');
    } catch (error) {
      setMessage({ type: 'error', key: 'auth.forgot.resetFailed' });
    } finally {
      setIsLoading(false);
    }
  };

  const resendCode = async () => {
    if (isLoading || secondsLeft > 0) return;
    setIsLoading(true);
    setMessage(null);
    try {
      const result = await requestEmailCode(email, 'password_reset');
      setAvailableAt(Date.now() + result.resendAfter * 1000);
      setNow(Date.now());
      setMessage({ type: 'success', key: 'auth.forgot.codeSent' });
    } catch (error) {
      setMessage({ type: 'error', key: mapRequestError(error) });
    } finally {
      setIsLoading(false);
    }
  };

  const inputClasses =
    'w-full bg-input-bg border border-input-border rounded-xl px-4 py-3.5 text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-focus-ring transition-colors disabled:opacity-60';

  const primaryButtonClasses =
    'w-full bg-primary text-primary-foreground hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed font-medium py-3.5 rounded-xl transition-colors flex items-center justify-center gap-2';

  const titleKey: AppMessageKey =
    step === 'code'
      ? 'auth.code.title'
      : step === 'password'
        ? 'auth.forgot.enterNewPassword'
        : step === 'done'
          ? 'auth.forgot.doneTitle'
          : 'auth.forgotPassword';

  const subtitle =
    step === 'code'
      ? t('auth.verify.sentTo', { email })
      : step === 'password'
        ? t('auth.pw.recoverySubtitle')
        : step === 'done'
          ? t('auth.forgot.resetSuccess')
          : t('auth.forgot.description');

  return (
    <div className="min-h-screen flex flex-col bg-app text-text-primary p-4 justify-center items-center">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold mb-3 text-text-primary">{t(titleKey)}</h1>
          <p className="text-text-secondary text-sm leading-relaxed px-4">{subtitle}</p>
        </div>

        {message && (
          <div
            className="mb-6 p-4 rounded-xl flex items-start gap-3 text-sm border bg-surface-elevated border-border-color text-text-primary"
            role="status"
            aria-live="polite"
          >
            {message.type === 'success' ? (
              <CheckCircle size={20} className="shrink-0 mt-0.5 text-text-primary" aria-hidden="true" />
            ) : (
              <AlertCircle size={20} className="shrink-0 mt-0.5 text-text-primary" aria-hidden="true" />
            )}
            <p className="leading-relaxed">{t(message.key)}</p>
          </div>
        )}

        {step === 'email' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
            className="space-y-4"
          >
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('auth.field.emailAddress')}
              className={inputClasses}
              disabled={isLoading}
              required
            />
            <button
              type="submit"
              disabled={isLoading || !email.trim()}
              className={primaryButtonClasses}
            >
              {isLoading ? (
                <div
                  className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin"
                  aria-label={t('common.loading')}
                />
              ) : (
                t('auth.forgot.sendResetLink')
              )}
            </button>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={verifyCode} className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(normalizeEmailCodeInput(e.target.value))}
              placeholder={t('auth.code.placeholder')}
              aria-label={t('auth.code.placeholder')}
              className={`${inputClasses} text-center text-2xl font-semibold tracking-[0.4em] placeholder:text-lg placeholder:font-normal placeholder:tracking-normal`}
              disabled={isLoading}
              required
            />
            <p className="text-xs text-text-secondary text-center">
              {t('auth.code.linkHint')}
            </p>
            <button type="submit" disabled={isLoading || code.length !== 6} className={primaryButtonClasses}>
              {isLoading ? t('auth.code.verifying') : t('auth.code.verify')}
            </button>
            <button
              type="button"
              onClick={() => void resendCode()}
              disabled={isLoading || secondsLeft > 0}
              className="w-full text-sm text-text-secondary hover:text-text-primary transition-colors disabled:opacity-60 py-2"
            >
              {secondsLeft > 0
                ? t('auth.verify.resendIn', { seconds: localizeDigits(secondsLeft, language) })
                : t('auth.verify.resend')}
            </button>
          </form>
        )}

        {step === 'password' && (
          <form onSubmit={submitReset} className="space-y-4">
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.pw.newPasswordPlaceholder')}
              className={inputClasses}
              disabled={isLoading}
              required
            />
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={t('auth.field.confirmPassword')}
              className={inputClasses}
              disabled={isLoading}
              required
            />
            <button type="submit" disabled={isLoading} className={primaryButtonClasses}>
              {isLoading ? t('auth.pw.saving') : t('auth.pw.save')}
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => navigate('/auth/login', { replace: true })}
              className={primaryButtonClasses}
            >
              {t('auth.pw.goToLogin')}
            </button>
          </div>
        )}

        {step !== 'done' && (
          <div className="mt-8 text-center">
            <button
              type="button"
              onClick={() => {
                if (step === 'code' || step === 'password') {
                  setStep('email');
                  setCode('');
                  setMessage(null);
                } else {
                  navigate(-1);
                }
              }}
              className="inline-flex items-center gap-2 text-text-secondary hover:text-text-primary transition-colors"
            >
              <ArrowLeft size={18} />
              <span>{t('auth.back')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ForgotPassword;
