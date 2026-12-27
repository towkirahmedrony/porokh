import React from 'react';
import Lottie from 'lottie-react';

export interface LottiePlayerProps {
  animationData: unknown;
  loop?: boolean;
  autoplay?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/** The actual `lottie-react` import, split out so the entry bundle stays small. */
const LottiePlayer: React.FC<LottiePlayerProps> = ({
  animationData,
  loop = true,
  autoplay = true,
  className,
  style,
}) => (
  <Lottie
    animationData={animationData as never}
    loop={loop}
    autoplay={autoplay}
    className={className}
    style={style}
  />
);

export default LottiePlayer;
