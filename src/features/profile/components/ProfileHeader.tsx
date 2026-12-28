import React, { memo } from 'react';
import { Edit3, ShieldCheck } from 'lucide-react';
import { UserProfileData } from '../types/profile';
import { PROFILE_DEFAULTS } from '../utils/profileConstants';
import { useLanguage } from '@/shared/i18n/LanguageProvider';

interface ProfileHeaderProps {
  user: UserProfileData | any; 
  onEdit: () => void;
}

const ProfileHeader: React.FC<ProfileHeaderProps> = memo(({ user, onEdit }) => {
  const { t } = useLanguage();
  
  // Data fallbacks
  const fullName = user?.full_name || user?.user_metadata?.full_name || t('profile.anonymousUser');
  const avatarUrl = user?.avatar_url || user?.user_metadata?.avatar_url || PROFILE_DEFAULTS.AVATAR_URL;
const bio = user?.bio || t('profile.bioPlaceholder');

  return (
    <div className="relative pt-10 pb-8 px-6 rounded-3xl shadow-sm flex flex-col items-center overflow-hidden transition-all duration-300 bg-card-bg border border-card-border">
      {/* Background Subtle Gradient */}
      <div className="absolute top-0 left-0 w-full h-24 opacity-20 pointer-events-none bg-gradient-to-b from-primary to-transparent" />

      <div className="relative z-10 mt-2">
        <div className="relative p-1 rounded-full bg-surface-elevated">
          <img 
            src={avatarUrl} 
            alt={fullName} 
            className="w-24 h-24 rounded-full object-cover shadow-md border-4 border-surface"
          />
        </div>
      </div>
      
      <div className="text-center mt-4 relative z-10">
        <h1 className="text-2xl font-bold flex items-center justify-center gap-2 font-['Noto_Sans_Bengali'] text-text-primary">
          {fullName}
          {user?.is_phone_verified && (
<span title={t('profile.verified')} className="inline-flex">
              <ShieldCheck size={18} className="text-green-500" />
            </span>
          )}
        </h1>
        <p className="text-sm mt-1 font-['Noto_Sans_Bengali'] font-medium text-text-secondary">
          {bio}
        </p>
      </div>

      {/* Action Area */}
      <div className="flex items-center gap-4 mt-6 relative z-10 w-full justify-center">
        <button 
          onClick={onEdit}
          className="flex items-center gap-2 px-8 py-2.5 text-sm rounded-2xl font-bold shadow-md transition-all active:scale-95 hover:opacity-90 font-['Noto_Sans_Bengali'] bg-primary text-primary-foreground"
        >
          <Edit3 size={16} />
          {t('profile.editProfile')}
        </button>
      </div>
    </div>
  );
});

ProfileHeader.displayName = 'ProfileHeader';

export default ProfileHeader;
