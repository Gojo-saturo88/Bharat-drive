import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';

/** Attempt fullscreen + landscape orientation lock silently on supported mobile browsers. */
export async function tryLockLandscape(): Promise<void> {
  try {
    const docEl = document.documentElement as HTMLElement & {
      requestFullscreen?: () => Promise<void>;
    };
    if (!document.fullscreenElement && docEl.requestFullscreen) {
      await docEl.requestFullscreen().catch(() => {});
    }
  } catch {
    // Ignore browsers blocking fullscreen
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (type: string) => Promise<void>;
    };
    if (orientation?.lock) {
      await orientation.lock('landscape').catch(() => {});
    }
  } catch {
    // Ignore iOS Safari / desktop / iframe restrictions silently
  }
}

/**
 * Prompts mobile/touch players holding their phone upright to rotate to landscape.
 * Never blocks desktop browsers or players who choose to dismiss.
 */
export function RotateToLandscapeOverlay() {
  const [showPrompt, setShowPrompt] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const check = () => {
      const coarse =
        window.matchMedia?.('(pointer: coarse)').matches ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
      const isPortrait = window.innerHeight > window.innerWidth;
      const isCompactDevice = Math.min(window.innerWidth, window.innerHeight) < 900;
      setShowPrompt(coarse && isPortrait && isCompactDevice);
      if (!isPortrait) {
        setDismissed(false);
      }
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  if (!showPrompt || dismissed) return null;

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0B0E14] px-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center mb-5">
        <RotateCcw className="w-8 h-8 text-amber-300 animate-pulse" />
      </div>
      <h2 className="font-display text-2xl font-bold text-white">
        Rotate to Landscape
      </h2>
      <p className="text-sm text-[#9AA4B4] mt-2 max-w-xs leading-relaxed">
        Bharat Drive plays best horizontally on mobile with full-width steering and camera controls.
      </p>
      <div className="flex flex-col items-center gap-3 mt-6">
        <button
          type="button"
          onClick={() => void tryLockLandscape()}
          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-sm font-bold shadow-lg cursor-pointer"
        >
          Switch to Landscape
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-xs text-[#94A3B8] hover:text-white underline underline-offset-4 cursor-pointer"
        >
          Continue in portrait
        </button>
      </div>
    </div>
  );
}
