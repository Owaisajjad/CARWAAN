import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { formatDateTime } from '../lib/firestoreService';
import type { BrowserNotificationState } from '../lib/notifications';
import type { NotificationRecord } from '../lib/types';

interface NotificationDropdownProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  notifications: NotificationRecord[];
  isUrdu: boolean;
  permission: BrowserNotificationState;
  onEnableAlerts: () => void;
  onMarkRead: (id: string) => void;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 12;
const PANEL_GAP = 8;
const MAX_PANEL_WIDTH = 384; // matches max-w-sm/md crisp dashboard dropdown
const MAX_PANEL_HEIGHT = 420;
const MIN_PANEL_HEIGHT = 180;

export const NotificationDropdown: React.FC<NotificationDropdownProps> = ({
  open,
  anchorRef,
  notifications,
  isUrdu,
  permission,
  onEnableAlerts,
  onMarkRead,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const panel = panelRef.current;
      const anchor = anchorRef.current;
      if (!panel || !anchor) return;

      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(MAX_PANEL_WIDTH, Math.max(240, vw - VIEWPORT_MARGIN * 2));

      // Align dropdown's trailing edge with the bell button (respecting RTL direction)
      const idealLeft = isUrdu ? rect.left : rect.right - width;
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(idealLeft, vw - width - VIEWPORT_MARGIN),
      );

      const top = Math.max(VIEWPORT_MARGIN, Math.round(rect.bottom + PANEL_GAP));
      const availableHeight = Math.max(
        MIN_PANEL_HEIGHT,
        Math.min(MAX_PANEL_HEIGHT, vh - top - VIEWPORT_MARGIN),
      );

      panel.style.width = `${width}px`;
      panel.style.left = `${Math.round(left)}px`;
      panel.style.top = `${top}px`;
      panel.style.maxHeight = `${availableHeight}px`;
    };

    updatePosition();
    window.addEventListener('resize', updatePosition, { passive: true });
    window.addEventListener('scroll', updatePosition, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, anchorRef, isUrdu, notifications.length]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, anchorRef, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={isUrdu ? 'اطلاعات' : 'Notifications'}
      dir={isUrdu ? 'rtl' : 'ltr'}
      className="fixed z-[1100] flex flex-col bg-white border border-[#DCE3DF] rounded-2xl shadow-xl overflow-hidden"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-[#DCE3DF]">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-sm font-bold text-[#14201B]">
            {isUrdu ? 'اطلاعات' : 'Notifications'}
          </p>
          {unreadCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#C26E08] text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button
              type="button"
              onClick={onEnableAlerts}
              className="text-xs font-semibold text-[#0E4D3A] hover:underline whitespace-nowrap"
            >
              {isUrdu ? 'فون الارٹس آن کریں' : 'Enable Alerts'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={isUrdu ? 'بند کریں' : 'Close'}
            className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-[#52635B] hover:bg-[#F6F8F6] hover:text-[#14201B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-1">
        {notifications.length === 0 ? (
          <p className="text-xs text-[#52635B] py-6 text-center">
            {isUrdu ? 'کوئی نئی اطلاع نہیں۔' : 'No notifications yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-[#DCE3DF]">
            {notifications.map((n) => (
              <li key={n.id} className="py-3 flex items-start justify-between gap-3">
                <div className="text-xs min-w-0">
                  <p className={n.isRead ? 'text-[#52635B] break-words' : 'text-[#14201B] font-semibold break-words'}>
                    {n.message}
                  </p>
                  <p className="text-[11px] text-[#52635B] mt-0.5">{formatDateTime(n.createdAt)}</p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => onMarkRead(n.id)}
                    className="text-[11px] text-[#0E4D3A] font-semibold shrink-0 hover:underline whitespace-nowrap"
                  >
                    {isUrdu ? 'پڑھ لیا' : 'Mark read'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
};
