import React from 'react';
import Icon from 'components/AppIcon';
import { useToast } from 'context/ToastContext';
import { translate } from 'i18n/I18nContext';

const ACCENT_BY_TYPE = {
  success: '#2f6b4f',
  error: 'var(--acc, #E4471B)',
  warning: '#b45309',
  info: 'var(--ink, #141414)',
};

const Toast = () => {
  const { toasts, removeToast, pauseToast, resumeToast } = useToast();
  // Rendered outside the router (App.jsx), so the language comes from <html lang>.
  const lang = typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'ar' : 'en';

  const visibleToasts = toasts.slice(-5);

  return (
    <div className="fixed bottom-4 end-4 z-50 flex flex-col gap-2 pointer-events-none">
      {visibleToasts.map((toast) => {
        const markColor = ACCENT_BY_TYPE[toast.type] || ACCENT_BY_TYPE.info;
        return (
          <div
            key={toast.id}
            className="toast-enter px-4 py-3 flex items-center gap-3 min-w-[280px] max-w-[400px] pointer-events-auto border"
            style={{
              background: 'var(--card, #F6F5F1)',
              color: 'var(--ink, #141414)',
              borderColor: 'var(--line, #CFCCC4)',
              borderInlineStart: `3px solid ${markColor}`,
            }}
            onMouseEnter={() => pauseToast(toast.id)}
            onMouseLeave={() => resumeToast(toast.id)}
          >
            <span
              className="inline-block w-2 h-2 shrink-0"
              style={{ background: markColor }}
              aria-hidden="true"
            />
            {/* Live region is the message only (#138): errors interrupt
                (role=alert), the rest are polite; the dismiss button is
                outside it so it is not announced as part of the toast. */}
            <p
              dir="auto"
              className="flex-1 text-sm font-medium"
              role={toast.type === 'error' ? 'alert' : 'status'}
              aria-atomic="true"
            >
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="shrink-0 p-1 min-w-[24px] min-h-[24px] opacity-70 hover:opacity-100 transition-opacity"
              style={{ color: 'var(--mute, #5F5D58)' }}
              aria-label={translate(lang, 'toast.dismissLabel')}
              title={translate(lang, 'toast.dismiss')}
            >
              <Icon name="X" size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default Toast;
