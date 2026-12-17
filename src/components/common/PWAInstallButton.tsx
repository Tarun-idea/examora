import React, { useEffect, useState } from 'react';
import {
  Download,
  MonitorSmartphone,
  Share,
  PlusSquare,
  X,
} from 'lucide-react';
import { toastSuccess } from '../../services/toastStore.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// Module-level store ensures deferred prompt persists across Landing <-> Workspace switches
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptSubscribers = new Set<() => void>();

function notifyPromptSubscribers() {
  promptSubscribers.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyPromptSubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedDeferredPrompt = null;
    notifyPromptSubscribers();
    toastSuccess(
      'ExamFlow Installed',
      'You can now launch ExamFlow directly from your Desktop, Dock, or Home Screen.'
    );
  });
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function checkIsIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes('Mac') && 'ontouchend' in document)
  );
}

interface PWAInstallButtonProps {
  className?: string;
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  compact = false,
}) => {
  const [canNativePrompt, setCanNativePrompt] = useState<boolean>(
    () => Boolean(sharedDeferredPrompt)
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    checkIsStandalone()
  );
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);
  const isIos = checkIsIosDevice();

  useEffect(() => {
    const syncPromptState = () => {
      setCanNativePrompt(Boolean(sharedDeferredPrompt));
      setIsStandalone(checkIsStandalone());
    };
    promptSubscribers.add(syncPromptState);

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = () => syncPromptState();
    mediaQuery?.addEventListener?.('change', onDisplayModeChange);

    return () => {
      promptSubscribers.delete(syncPromptState);
      mediaQuery?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  useEffect(() => {
    if (!showGuideModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuideModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuideModal]);

  if (isStandalone) return null;

  const handleInstallClick = async () => {
    if (sharedDeferredPrompt) {
      try {
        await sharedDeferredPrompt.prompt();
        const choice = await sharedDeferredPrompt.userChoice;
        if (choice?.outcome === 'accepted') {
          sharedDeferredPrompt = null;
          notifyPromptSubscribers();
        }
        return;
      } catch {
        // Fall through to guide modal if browser blocks prompt inside an embedded frame
      }
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        title="Install ExamFlow as a Desktop or Mobile App"
        className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl border border-[#E4E1DA] dark:border-purple-500/35 bg-[#F3F1EC] dark:bg-[#141842] hover:bg-violet-50 dark:hover:bg-purple-500/20 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${className}`}
      >
        <Download className="w-3.5 h-3.5 text-violet-600 dark:text-purple-400 shrink-0" />
        <span className={compact ? 'hidden md:inline' : ''}>
          {canNativePrompt ? 'Install App' : 'Get App'}
        </span>
      </button>

      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install ExamFlow App"
          onClick={() => setShowGuideModal(false)}
          className="fixed inset-0 z-[130] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E1132] border border-[#E4E1DA] dark:border-purple-500/30 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E4E1DA] dark:border-purple-500/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-purple-500/20 flex items-center justify-center text-violet-700 dark:text-purple-300">
                  <MonitorSmartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Install ExamFlow App
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Launch directly in a standalone desktop or mobile window
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {isIos ? (
                <ol className="space-y-3 list-decimal list-inside">
                  <li>
                    Open ExamFlow directly in <strong>Safari</strong> on your iPhone or iPad.
                  </li>
                  <li className="flex items-start gap-1.5">
                    <span>2. Tap the</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 font-bold text-slate-900 dark:text-white">
                      <Share className="w-3.5 h-3.5 text-violet-600 dark:text-purple-400" />
                      Share
                    </span>
                    <span>button at the bottom or top toolbar.</span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <span>3. Select</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 font-bold text-slate-900 dark:text-white">
                      <PlusSquare className="w-3.5 h-3.5 text-violet-600 dark:text-purple-400" />
                      Add to Home Screen
                    </span>
                    <span>and tap <strong>Add</strong>.</span>
                  </li>
                </ol>
              ) : (
                <div className="space-y-2.5">
                  <p>
                    ExamFlow installs natively on <strong>Windows, macOS, Linux, and Android</strong> in Google Chrome or Microsoft Edge:
                  </p>
                  <ul className="space-y-2 list-disc list-inside text-slate-600 dark:text-slate-300">
                    <li>
                      Open ExamFlow in its own full browser tab (outside an embedded preview frame) over HTTPS.
                    </li>
                    <li>
                      Click the <strong>Install App</strong> icon on the right side of the browser address bar, or open the browser menu and select <strong>Install ExamFlow</strong>.
                    </li>
                  </ul>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#E4E1DA] dark:border-purple-500/20 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
