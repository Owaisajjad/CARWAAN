import React, { useState } from 'react';
import { MessageSquare, Send, ArrowRight } from 'lucide-react';
import type { AiChatResponse, ExtractedBookingDraft, Language, RouteRecord } from '../lib/types';

interface MessageItem {
  role: 'user' | 'assistant';
  content: string;
  provider?: AiChatResponse['provider'];
}

interface Props {
  language: Language;
  routes: RouteRecord[];
  currentDraft: ExtractedBookingDraft;
  onApplyDraft: (draft: ExtractedBookingDraft) => void;
}

const SUGGESTIONS_EN = [
  'Mujhe ASC se Shobra Chowk jana hai',
  '2 women passengers, need a shared seat now',
  'Private ride to Nowshera Bus Terminal tomorrow 9 AM',
];
const SUGGESTIONS_UR = [
  'مجھے اے ایس سی سے شوبرا چوک جانا ہے',
  '2 خواتین ہیں، ابھی مشترکہ سیٹ چاہیے',
  'کل صبح 9 بجے فیملی کے لیے پرائیویٹ سواری چاہیے',
];

export const AiAssistantPanel: React.FC<Props> = ({
  language,
  routes,
  currentDraft,
  onApplyDraft,
}) => {
  const isUrdu = language === 'ur';
  const [messages, setMessages] = useState<MessageItem[]>([
    {
      role: 'assistant',
      content: isUrdu
        ? 'السلام علیکم! آپ اردو، رومن اردو یا انگلش میں بتا سکتے ہیں کہ کہاں جانا ہے۔ میں آپ کی درخواست کے لیے تفصیل تیار کر دوں گا۔'
        : 'Assalam-o-Alaikum! Tell me in Urdu, Roman Urdu, or English where you need to go. I will fill out your ride request form for admin approval.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState('');
  const [lastExtracted, setLastExtracted] = useState<ExtractedBookingDraft | null>(null);

  const sendMessage = async (preset?: string) => {
    const text = (preset ?? input).trim();
    if (!text || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, content: text }];
    setMessages(nextHistory);
    if (!preset) setInput('');
    setLoading(true);
    setFallbackNotice('');

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: nextHistory.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          currentDraft,
          language,
          routes: routes.map((r) => ({
            routeName: r.routeName,
            pickupArea: r.pickupArea,
            destinationArea: r.destinationArea,
          })),
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as AiChatResponse;
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply, provider: data.provider },
      ]);
      if (data.fallbackNotice) setFallbackNotice(data.fallbackNotice);
      if (data.extracted && Object.keys(data.extracted).length > 0) {
        setLastExtracted(data.extracted);
      }
    } catch {
      setFallbackNotice(
        isUrdu
          ? 'اسسٹنٹ عارضی طور پر بند ہے۔ آپ نیچے دستی فارم سے بکنگ جاری رکھ سکتے ہیں۔'
          : 'Assistant is temporarily unavailable. Your message is kept — continue in the manual booking form.',
      );
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          provider: 'fallback',
          content: isUrdu
            ? 'معذرت، رابطے میں دشواری ہوئی۔ براہِ کرم اپنا پک اپ اور منزل دستی فارم میں درج کر کے درخواست بھیج دیں۔'
            : 'Sorry, I could not connect right now. Please complete your pickup and destination directly in the booking form.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 md:p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[#14201B] inline-flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#0E4D3A]" />
            <span>{isUrdu ? 'کارواں بکنگ اسسٹنٹ' : 'CARwaan Booking Assistant'}</span>
          </h2>
          <p className="text-sm text-[#52635B]">
            {isUrdu
              ? 'اردو، رومن اردو یا انگلش میں لکھیں۔ اسسٹنٹ بکنگ منظور یا حتمی کرایہ طے نہیں کرتا۔'
              : 'Write in Urdu, Roman Urdu, or English. The assistant prepares your request only — admin approves bookings and fares.'}
          </p>
        </div>
      </div>

      {fallbackNotice && (
        <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] px-4 py-3 text-xs text-[#7C4A03]">
          {fallbackNotice}
        </div>
      )}

      <div className="h-72 overflow-y-auto rounded-xl bg-[#F6F8F6] border border-[#DCE3DF] p-4 space-y-3">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#0E4D3A] text-white'
                  : 'bg-white border border-[#DCE3DF] text-[#14201B]'
              }`}
            >
              {m.content}
            </div>
            {m.provider && m.role === 'assistant' && (
              <span className="mt-1 text-[11px] text-[#52635B]">
                {m.provider === 'groq'
                  ? 'Groq'
                  : m.provider === 'gemini'
                    ? 'Gemini fallback'
                    : 'Manual form helper'}
              </span>
            )}
          </div>
        ))}
        {loading && (
          <div className="text-xs text-[#52635B]">
            {isUrdu ? 'جواب تیار ہو رہا ہے...' : 'Understanding your request...'}
          </div>
        )}
      </div>

      {lastExtracted && (
        <div className="rounded-xl bg-[#E7F0EC] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#14201B] space-y-0.5">
            <p className="font-semibold">
              {isUrdu ? 'سمجھی گئی تفصیلات:' : 'Extracted ride details:'}
            </p>
            <p className="text-[#52635B]">
              {[
                lastExtracted.pickupLocation && `From: ${lastExtracted.pickupLocation}`,
                lastExtracted.destination && `To: ${lastExtracted.destination}`,
                lastExtracted.passengerCount && `${lastExtracted.passengerCount} pax`,
                lastExtracted.seatingGroup,
                lastExtracted.rideType,
                lastExtracted.scheduledTime,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onApplyDraft(lastExtracted)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-[#0B3E2F]"
          >
            <span>{isUrdu ? 'فارم میں بھریں' : 'Fill Booking Form'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(isUrdu ? SUGGESTIONS_UR : SUGGESTIONS_EN).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => sendMessage(s)}
            className="px-3 py-2 min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-xs text-[#14201B] hover:bg-[#E7F0EC] text-left"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={1000}
          placeholder={
            isUrdu
              ? 'مثال: مجھے اے ایس سی سے شوبرا چوک جانا ہے'
              : 'Example: Mujhe ASC se Shobra Chowk jana hai'
          }
          className="flex-1 min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-4 text-sm text-[#14201B] focus:outline-none focus:ring-2 focus:ring-[#0E4D3A]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="Send message to assistant"
          className="min-h-[46px] min-w-[46px] flex items-center justify-center rounded-xl bg-[#0E4D3A] text-white disabled:opacity-50 hover:bg-[#0B3E2F]"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
