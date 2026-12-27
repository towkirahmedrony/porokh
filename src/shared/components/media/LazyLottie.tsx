import React, { Suspense, lazy } from 'react';

/**
 * Lottie player behind a dynamic import.
 *
 * `lottie-web` is ~600 KB of source and every empty state in the app uses it,
 * so a static import put it in the startup bundle even though an empty state is
 * never on the first screen. The player is loaded the first time an empty state
 * actually renders; until then the box keeps its size so the layout does not
 * jump.
 */
const LottiePlayer = lazy(() => import('./LottiePlayer'));

export interface LazyLottieProps {
  animationData: unknown;
  loop?: boolean;
  autoplay?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const LazyLottie: React.FC<LazyLottieProps> = ({
  animationData,
  loop = true,
  autoplay = true,
  className,
  style,
}) => (
  <Suspense fallback={<div className={className} style={style} aria-hidden="true" />}>
    <LottiePlayer
      animationData={animationData}
      loop={loop}
      autoplay={autoplay}
      className={className}
      style={style}
    />
  </Suspense>
);

export default LazyLottie;
