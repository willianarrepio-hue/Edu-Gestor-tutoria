import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type DeviceModePreference = 'auto' | 'mobile' | 'desktop';
export type DetectedDeviceKind = 'mobile' | 'tablet' | 'desktop';

interface DeviceModeContextValue {
  modePreference: DeviceModePreference;
  detectedDevice: DetectedDeviceKind;
  isMobileLayout: boolean;
  isTouchDevice: boolean;
  setModePreference: (pref: DeviceModePreference) => void;
  toggleQuickMode: () => void;
}

const STORAGE_KEY = 'edumanage_device_mode_v1';

const DeviceModeContext = createContext<DeviceModeContextValue | null>(null);

function detectDeviceSnapshot(): { kind: DetectedDeviceKind; touch: boolean } {
  if (typeof window === 'undefined') {
    return { kind: 'desktop', touch: false };
  }

  const width = window.innerWidth || document.documentElement.clientWidth || 1024;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isPhoneUA = /Android.*Mobile|iPhone|iPod|IEMobile|Opera Mini|BlackBerry/i.test(ua);
  const isTabletUA = /iPad|Android(?!.*Mobile)|Tablet/i.test(ua);
  const touch = coarsePointer || touchPoints > 0 || isPhoneUA || isTabletUA;

  if (width < 768 || (isPhoneUA && width < 900)) {
    return { kind: 'mobile', touch };
  }
  if ((width < 1024 && touch) || isTabletUA) {
    return { kind: 'tablet', touch };
  }
  return { kind: 'desktop', touch };
}

function readStoredPreference(): DeviceModePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'auto' || raw === 'mobile' || raw === 'desktop') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export const DeviceModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [modePreference, setModePreferenceState] = useState<DeviceModePreference>(readStoredPreference);
  const [snapshot, setSnapshot] = useState<{ kind: DetectedDeviceKind; touch: boolean }>(() =>
    detectDeviceSnapshot()
  );

  useEffect(() => {
    const update = () => {
      setSnapshot(detectDeviceSnapshot());
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    const mq = window.matchMedia?.('(pointer: coarse)');
    mq?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  const setModePreference = useCallback((pref: DeviceModePreference) => {
    setModePreferenceState(pref);
    try {
      localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      // ignore storage errors
    }
  }, []);

  const isMobileLayout = useMemo(() => {
    if (modePreference === 'mobile') return true;
    if (modePreference === 'desktop') return false;
    return snapshot.kind === 'mobile';
  }, [modePreference, snapshot.kind]);

  const toggleQuickMode = useCallback(() => {
    setModePreference(isMobileLayout ? 'desktop' : 'mobile');
  }, [isMobileLayout, setModePreference]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.deviceMode = isMobileLayout ? 'mobile' : 'desktop';
    root.dataset.detectedDevice = snapshot.kind;
    if (isMobileLayout) {
      root.classList.add('device-mobile');
      root.classList.remove('device-desktop');
    } else {
      root.classList.add('device-desktop');
      root.classList.remove('device-mobile');
    }
  }, [isMobileLayout, snapshot.kind]);

  const value = useMemo<DeviceModeContextValue>(
    () => ({
      modePreference,
      detectedDevice: snapshot.kind,
      isMobileLayout,
      isTouchDevice: snapshot.touch,
      setModePreference,
      toggleQuickMode
    }),
    [modePreference, snapshot.kind, snapshot.touch, isMobileLayout, setModePreference, toggleQuickMode]
  );

  return <DeviceModeContext.Provider value={value}>{children}</DeviceModeContext.Provider>;
};

export function useDeviceMode(): DeviceModeContextValue {
  const ctx = useContext(DeviceModeContext);
  if (!ctx) {
    return {
      modePreference: 'auto',
      detectedDevice: 'desktop',
      isMobileLayout: false,
      isTouchDevice: false,
      setModePreference: () => undefined,
      toggleQuickMode: () => undefined
    };
  }
  return ctx;
}
