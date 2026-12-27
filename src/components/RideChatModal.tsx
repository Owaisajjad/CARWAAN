import React, { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { CHAT_OPEN_STATUSES, QUICK_CHAT_MESSAGES } from '../lib/constants';
import {
  formatTimeAgo,
  markChatMessagesRead,
  sendChatMessage,
  subscribeChatMessages,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import type { BookingRecord, ChatMessageRecord, Language, UserRole } from '../lib/types';

interface Props {
  booking: BookingRecord;
  currentUid: string;
  currentName: string;
  currentRole: UserRole;
  language: Language;
  onClose: () => void;
}

export const RideChatModal: React.FC<Props> = ({
  booking,
  currentUid,
  currentName,
  currentRole,
  language,
  onClose,
}) => {
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isUrdu = language === 'ur';

  const canSend =
    currentRole === 'admin' || CHAT_OPEN_STATUSES.includes(booking.bookingStatus);

  useEffect(() => {
    const unsub = subscribeChatMessages(
      booking.id,
      (rows) => {
        setMessages(rows);
        setError('');
        void markChatMessagesRead(booking.id, rows, currentRole);
      },
      (err) => setError(formatUserFriendlyError(err, isUrdu)),
    );
    return unsub;
  }, [booking.id, currentRole, isUrdu]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (content?: string) => {
    const value = (content ?? text).trim();
    if (!value || !canSend || sending) return;
    setSending(true);
    setError('');
    try {
      await sendChatMessage({
        booking,
        senderId: currentUid,
        senderName: currentName,
        senderRole: currentRole,
        message: value,
      });
      if (!content) setText('');
    } catch (err) {
      setError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 md:p-4" role="dialog" aria-modal="true">
      <div className="w-full md:max-w-lg h-[88vh] md:h-[620px] flex flex-col rounded-t-3xl md:rounded-2xl bg-white border border-[#DCE3DF] overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#DCE3DF]">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#14201B] truncate">
              {isUrdu ? 'نجی رائیڈ چیٹ' : 'Private Ride Chat'}
            </h3>
            <p className="text-xs text-[#52635B] truncate">
              {booking.pickupLocation} → {booking.destination}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-[#F6F8F6]">
          {!booking.driverId && currentRole === 'passenger' && (
            <p className="text-xs text-[#7C4A03] bg-[#FDF3E3] rounded-xl px-3 py-2 text-center">
              {isUrdu
                ? 'ڈرائیور تفویض ہونے کے بعد آپ کا پیغام ڈرائیور کو ملے گا۔'
                : 'Your driver has not been assigned yet — messages will appear once a driver is assigned.'}
            </p>
          )}
          {messages.length === 0 ? (
            <p className="text-sm text-[#52635B] text-center py-8">
              {isUrdu
                ? 'ابھی کوئی پیغام نہیں۔ نیچے سے فوری پیغام بھیج سکتے ہیں۔'
                : 'No messages yet. Use a quick reply below or send a message.'}
            </p>
          ) : (
            messages.map((msg) => {
              const mine = msg.senderId === currentUid;
              return (
                <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm ${
                      mine
                        ? 'bg-[#0E4D3A] text-white'
                        : 'bg-white border border-[#DCE3DF] text-[#14201B]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{msg.message}</p>
                  </div>
                  <span className="mt-1 text-[11px] text-[#52635B]">
                    {mine ? (isUrdu ? 'آپ' : 'You') : `${msg.senderName} (${msg.senderRole})`} · {formatTimeAgo(msg.createdAt, isUrdu)}
                  </span>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="px-5 py-2 bg-[#FEF2F2] text-xs text-[#991B1B] border-t border-[#FECACA]">
            {error}
          </div>
        )}

        {canSend ? (
          <div className="border-t border-[#DCE3DF] bg-white p-4 space-y-3 pb-safe">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {QUICK_CHAT_MESSAGES.map((qm) => (
                <button
                  key={qm.en}
                  type="button"
                  onClick={() => handleSend(isUrdu ? qm.ur : qm.en)}
                  disabled={sending}
                  className="px-3 py-2 min-h-[38px] rounded-xl bg-[#E7F0EC] text-[#0E4D3A] text-xs font-medium hover:bg-[#D5E4DD] whitespace-nowrap shrink-0"
                >
                  {isUrdu ? qm.ur : qm.en}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={600}
                placeholder={isUrdu ? 'پیغام لکھیں...' : 'Write a message...'}
                className="flex-1 min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-4 text-sm text-[#14201B] focus:outline-none focus:ring-2 focus:ring-[#0E4D3A]"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Send message"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#0E4D3A] text-white disabled:opacity-50 hover:bg-[#0B3E2F]"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        ) : (
          <div className="border-t border-[#DCE3DF] bg-[#F6F8F6] px-5 py-4 text-center text-xs text-[#52635B] pb-safe">
            {isUrdu
              ? 'یہ سفر ختم یا منسوخ ہو چکا ہے۔ پیغامات صرف دیکھنے کے لیے محفوظ ہیں۔'
              : 'This ride has ended. Messages remain available as read-only history.'}
          </div>
        )}
      </div>
    </div>
  );
};
