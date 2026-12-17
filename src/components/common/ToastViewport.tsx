import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';
import {
  ToastItem,
  ToastVariant,
  dismissToast,
  getToasts,
  subscribeToasts,
} from '../../services/toastStore.ts';

interface ToastViewportProps {
  suppressed?: boolean;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    icon: React.ComponentType<{ className?: string }>;
    iconCls: string;
  }
> = {
  success: {
    container:
      'bg-white dark:bg-[#0E1132] border-emerald-300 dark:border-emerald-500/45 text-slate-900 dark:text-white shadow-xl shadow-slate-900/10 dark:shadow-black/50',
    icon: CheckCircle2,
    iconCls: 'text-emerald-600 dark:text-emerald-400',
  },
  error: {
    container:
      'bg-white dark:bg-[#0E1132] border-rose-300 dark:border-rose-500/45 text-slate-900 dark:text-white shadow-xl shadow-slate-900/10 dark:shadow-black/50',
    icon: AlertCircle,
    iconCls: 'text-rose-600 dark:text-rose-400',
  },
  warning: {
    container:
      'bg-white dark:bg-[#0E1132] border-amber-300 dark:border-amber-500/45 text-slate-900 dark:text-white shadow-xl shadow-slate-900/10 dark:shadow-black/50',
    icon: AlertTriangle,
    iconCls: 'text-amber-600 dark:text-amber-400',
  },
  info: {
    container:
      'bg-white dark:bg-[#0E1132] border-violet-300 dark:border-purple-500/45 text-slate-900 dark:text-white shadow-xl shadow-slate-900/10 dark:shadow-black/50',
    icon: Info,
    iconCls: 'text-violet-600 dark:text-purple-400',
  },
};

export const ToastViewport: React.FC<ToastViewportProps> = ({
  suppressed = false,
}) => {
  const [items, setItems] = useState<ToastItem[]>(() => getToasts());

  useEffect(() => {
    return subscribeToasts(() => {
      setItems(getToasts());
    });
  }, []);

  if (suppressed || items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed top-4 right-4 left-4 sm:left-auto sm:w-full sm:max-w-sm z-[140] flex flex-col gap-2.5 pointer-events-none"
    >
      {items.map((item) => {
        const style = VARIANT_STYLES[item.variant] || VARIANT_STYLES.info;
        const Icon = style.icon;
        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto rounded-2xl border p-3.5 flex items-start gap-3 transition-all ${style.container}`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.iconCls}`} />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-extrabold leading-snug">
                {item.title}
              </div>
              {item.description && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                  {item.description}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(item.id)}
              className="p-1.5 -m-1 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
