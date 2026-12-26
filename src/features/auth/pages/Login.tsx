import { Link } from 'react-router-dom';
import LoginForm from '../components/LoginForm';
import SocialLogin from '../components/SocialLogin';
import AuthBrandHeader from '../components/AuthBrandHeader';
import { useLanguage } from '@/shared/i18n/LanguageProvider';

export default function Login() {
  const { t } = useLanguage();

  return (
    <div className="min-h-screen w-full flex flex-col justify-center items-center px-4 py-8 bg-app">
      <div className="w-full max-w-[400px] flex flex-col items-center">
        
        {/* Logo, Title and Subtitle */}
        <AuthBrandHeader />

        {/* Form Elements */}
        <LoginForm />

        {/* Social Login Buttons */}
        <SocialLogin />

        {/* Bottom Registration Link */}
        <div className="w-full mt-6 flex justify-center items-center text-[15px]">
          <span className="text-text-secondary">
            {t('auth.noAccount')}
          </span>
          <Link 
            to="/auth/register" 
            className="font-bold ml-1.5 text-text-primary hover:text-text-secondary hover:underline transition-colors"
          >
            {t('auth.signUp')}
          </Link>
        </div>
        
      </div>
    </div>
  );
}
