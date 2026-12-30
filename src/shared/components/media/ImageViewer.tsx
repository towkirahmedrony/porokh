import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { useBackInterceptor } from '@/app/navigation/useBackInterceptor';
import { useModalBackClose } from '@/app/navigation/useModalBackClose';

export interface ImageViewerProps {
  /** Image to show; the viewer is closed while this is null. */
  src: string | null;
  alt?: string;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

const clampScale = (value: number): number =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

/**
 * Full-screen image preview.
 *
 * The attachment stays inside the app: there is no link and no external tab,
 * and the image keeps its aspect ratio at any screen size. Back — browser or
 * Android — closes the preview instead of leaving the page underneath, so the
 * conversation the image came from is still there when it closes.
 */
const ImageViewer: React.FC<ImageViewerProps> = ({ src, alt = '', onClose }) => {
  const { t } = useLanguage();
  const isOpen = Boolean(src);

  const [scale, setScale] = useState(MIN_SCALE);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; scale: number } | null>(null);

  // Browser Back pops the entry this preview pushed; Android Back runs the
  // same close through the interceptor registry.
  const close = useModalBackClose(isOpen, onClose);
  useBackInterceptor(close, isOpen);

  useEffect(() => {
    setScale(MIN_SCALE);
  }, [src]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, close]);

  const distanceBetweenPointers = useCallback((): number => {
    const points = [...pointersRef.current.values()];
    if (points.length < 2) return 0;
    const [a, b] = points;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }, []);

  const handlePointerDown = (event: React.PointerEvent): void => {
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointersRef.current.size === 2) {
      pinchRef.current = {
        distance: distanceBetweenPointers(),
        scale,
      };
    }
  };

  const handlePointerMove = (event: React.PointerEvent): void => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    const pinch = pinchRef.current;
    if (!pinch || pointersRef.current.size !== 2 || pinch.distance <= 0) return;

    setScale(clampScale((pinch.scale * distanceBetweenPointers()) / pinch.distance));
  };

  const handlePointerEnd = (event: React.PointerEvent): void => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
  };

  if (!isOpen || !src) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('common.imagePreview')}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 overscroll-contain"
      onClick={close}
    >
      <button
        type="button"
        onClick={close}
        aria-label={t('common.close')}
        className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <X size={22} aria-hidden="true" />
      </button>

      <img
        src={src}
        alt={alt}
        draggable={false}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => {
          event.stopPropagation();
          setScale((current) => (current > MIN_SCALE ? MIN_SCALE : 2));
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        style={{ transform: `scale(${scale})` }}
        className="max-h-full max-w-full touch-none select-none object-contain transition-transform duration-100 motion-reduce:transition-none"
      />
    </div>
  );
};

export default ImageViewer;
