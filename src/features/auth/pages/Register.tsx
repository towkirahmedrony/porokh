import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import RegisterForm from '../components/RegisterForm';
import AuthBrandHeader from '../components/AuthBrandHeader';
import { rememberPendingVerificationEmail } from '../utils/pendingVerification';
import { useLanguage } from '@/shared/i18n/LanguageProvider';

export default function Register() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const refCode = searchParams.get('ref');
  const { t } = useLanguage();

  return (
    <div className="min-h-screen w-full flex flex-col justify-center items-center px-4 py-8 bg-app">
      <div className="w-full max-w-[400px] flex flex-col items-center">
        
        {/* Logo, Title and Subtitle */}
        <AuthBrandHeader>
          {refCode && (
            <div className="mt-3 px-4 py-1.5 rounded-full bg-badge-bg border border-border-color">
              <p className="text-xs font-bold text-badge-text">
                {t('auth.referralCodeActive', { code: refCode })}
              </p>
            </div>
          )}
        </AuthBrandHeader>

        {/* Registration Form */}
        <RegisterForm
          defaultRefCode={refCode}
          onSuccess={(email) => {
            rememberPendingVerificationEmail(email);
            navigate('/auth/verify-email', {
              replace: true,
              state: { email },
            });
          }}
        />

        {/* Bottom Login Link (Text Only) */}
        <div className="w-full mt-6 flex justify-center items-center text-[15px]">
          <span className="text-text-secondary">
            {t('auth.hasAccount')}
          </span>
          <Link 
            to="/auth/login" 
            className="font-bold ml-1.5 text-text-primary hover:text-text-secondary hover:underline transition-colors"
          >
            {t('auth.loginCta')}
          </Link>
        </div>

      </div>
    </div>
  );
}
