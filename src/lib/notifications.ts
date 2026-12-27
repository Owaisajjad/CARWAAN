import { useEffect, useRef, useState } from 'react';
import type { Language, NotificationRecord } from './types';

export type BrowserNotificationState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermission(): BrowserNotificationState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<BrowserNotificationState> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function showDeviceNotification(params: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions = {
    body: params.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: params.tag || 'carwaan-alert',
    data: { url: params.url || '/' },
  };

  try {
    // Service worker notification works inside installed PWAs and Android TWA APKs.
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, options);
        return true;
      }
    }
    new Notification(params.title, options);
    return true;
  } catch {
    return false;
  }
}

function playSoftChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Silent fallback when audio autoplay is blocked
  }
}

export function useNotificationAlerts(
  notifications: NotificationRecord[],
  language: Language,
) {
  const seenRef = useRef<Set<string> | null>(null);
  const [toast, setToast] = useState<NotificationRecord | null>(null);
  const [permission, setPermission] = useState<BrowserNotificationState>(() =>
    getNotificationPermission(),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (seenRef.current === null) {
        seenRef.current = new Set();
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Seed existing notification IDs on first snapshot so old items never spam on load.
    if (seenRef.current === null) {
      if (notifications.length > 0) {
        seenRef.current = new Set(notifications.map((n) => n.id));
      }
      return;
    }

    const fresh = notifications.filter((n) => !n.isRead && !seenRef.current!.has(n.id));
    for (const n of notifications) {
      seenRef.current.add(n.id);
    }

    if (fresh.length === 0) return;

    const latest = fresh[0];
    setToast(latest);
    playSoftChime();

    const title =
      latest.notificationType === 'chat_message'
        ? language === 'ur'
          ? 'کارواں · نیا پیغام'
          : 'CARwaan · New Chat Message'
        : language === 'ur'
          ? 'کارواں · نئی اطلاع'
          : 'CARwaan · Ride Update';

    void showDeviceNotification({
      title,
      body: latest.message,
      tag: `carwaan-${latest.bookingId || latest.id}`,
      url: '/',
    });

    const timer = window.setTimeout(() => {
      setToast((prev) => (prev?.id === latest.id ? null : prev));
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [notifications, language]);

  const enableAlerts = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      await showDeviceNotification({
        title: language === 'ur' ? 'کارواں اطلاعات فعال' : 'CARwaan Alerts Enabled',
        body:
          language === 'ur'
            ? 'اب آپ کو نئے پیغامات اور سواری اپڈیٹس کی اطلاع ملے گی۔'
            : 'You will now receive ride updates and chat message alerts.',
        tag: 'carwaan-enabled',
      });
    }
    return result;
  };

  return {
    toast,
    dismissToast: () => setToast(null),
    permission,
    enableAlerts,
  };
}
