import React from 'react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { LeaderboardUser } from '../types/leaderboard';
import { localizeDigits } from '@/shared/i18n/messages';

interface Props {
  user: LeaderboardUser; 
  index: number;
  isFooter?: boolean;
}

export const UserRow: React.FC<Props> = ({ user, index, isFooter = false }) => {
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  
  if (!user) return null;
  const isTop3 = user.rank <= 3 && !isFooter;

  const handleProfileClick = () => {
    if (user.is_current_user) {
      navigate('/profile');
    } else {
      const target = user.username || user.id;
      navigate(`/profile/view/${target}`);
    }
  };

  const displayName = user.full_name || t('leaderboard.unknownStudent');

  const rankColors: Record<number, string> = {
    1: '#EAB308', // Gold
    2: '#94A3B8', // Silver
    3: '#C2410C', // Bronze
  };

  const getRankColor = (rank: number) => rankColors[rank] || undefined;

  return (
    <motion.button
      type="button"
      onClick={handleProfileClick}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: isFooter ? 0 : Math.min(index, 12) * 0.03 }}
      className={`w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
        isFooter
          ? 'bg-transparent'
          : user.is_current_user
            ? 'bg-primary/10 ring-1 ring-primary/30'
            : 'bg-card-bg border border-border-color'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 shrink-0 rounded-full p-[1.5px] flex items-center justify-center ${!isTop3 ? 'bg-secondary' : ''}`}
          style={isTop3 ? { backgroundColor: getRankColor(user.rank) } : undefined}
        >
          <img
            src={user.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${displayName}`}
            alt=""
            className="w-full h-full rounded-full object-cover bg-secondary"
          />
        </div>

        <div className="flex flex-col min-w-0">
            <span className={`text-sm font-semibold truncate ${user.is_current_user ? 'text-primary' : 'text-text-primary'}`}>
                {displayName}
            </span>
            <span className="text-xs truncate text-text-secondary">
                {user.institution || t('leaderboard.student')}
            </span>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end">
        <span
          className={`text-base font-bold font-['Inter'] leading-none mb-0.5 ${isTop3 ? 'text-text-primary' : 'text-text-secondary'}`}
        >
          {localizeDigits(user.rank, language)}
        </span>
        <span className="text-xs font-medium text-text-secondary">{localizeDigits(user.total_score || 0, language)} {t('leaderboard.xp')}</span>
      </div>
    </motion.button>
  );
};
