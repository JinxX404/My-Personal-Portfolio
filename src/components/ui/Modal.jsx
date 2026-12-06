import React, { useEffect, useRef, useCallback } from 'react';
import Icon from 'components/AppIcon';
import { useFocusTrap } from 'hooks/useFocusTrap';
import { useI18n } from 'i18n/I18nContext';

const Modal = ({ isOpen, onClose, title, children, footer, size = 'md' }) => {
  const modalRef = useRef(null);
  const { t } = useI18n();
  const focusTrapRef = useFocusTrap(isOpen);

  const combinedRef = useCallback((node) => {
    modalRef.current = node;
    if (typeof focusTrapRef === 'function') {
      focusTrapRef(node);
    } else if (focusTrapRef) {
      focusTrapRef.current = node;
    }
  }, [focusTrapRef]);

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="a-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`a-sheet ${size === 'xl' ? 'a-sheet-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
        ref={combinedRef}
      >
        <div className="a-sheet-head">
          <h2 className="a-cond text-xl">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="a-btn a-btn-ghost"
            aria-label={t('modal.close')}
          >
            <Icon name="X" size={18} />
          </button>
        </div>
        <div className="a-sheet-body">{children}</div>
        {footer && <div className="a-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
};

export default Modal;
