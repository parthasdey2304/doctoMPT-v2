export type DeviceOS = 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'unknown';

export interface DeviceInfo {
  os: DeviceOS;
  isMobile: boolean;
  isTablet: boolean;
  isPhoneOrTablet: boolean;
  supportsGyro: boolean;
  needsIosMotionPermission: boolean;
  label: string;
  cameraPromptText: string;
}

export function detectDevice(): DeviceInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      os: 'unknown',
      isMobile: false,
      isTablet: false,
      isPhoneOrTablet: false,
      supportsGyro: false,
      needsIosMotionPermission: false,
      label: 'Desktop',
      cameraPromptText: 'Turn on your camera to show Dr. DoctoMPT what you see.',
    };
  }

  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;

  const isAndroid = /Android/i.test(ua);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isIPad =
    /iPad/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const isIOS = isIPhone || isIPad;

  const isTablet =
    isIPad ||
    (isAndroid && !/Mobile/i.test(ua)) ||
    /Tablet|Silk|PlayBook/i.test(ua);

  const isMobile =
    isIPhone || (isAndroid && /Mobile/i.test(ua)) || /webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);

  let os: DeviceOS = 'unknown';
  let label = 'Desktop';
  if (isAndroid) {
    os = 'android';
    label = isTablet ? 'Android Tablet' : 'Android Phone';
  } else if (isIOS) {
    os = 'ios';
    label = isIPad ? 'iPad (iOS)' : 'iPhone (iOS)';
  } else if (/Win/i.test(platform) || /Windows/i.test(ua)) {
    os = 'windows';
    label = 'Windows';
  } else if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) {
    os = 'macos';
    label = 'macOS';
  } else if (/Linux/i.test(platform) || /Linux/i.test(ua)) {
    os = 'linux';
    label = 'Linux';
  }

  const isPhoneOrTablet = isMobile || isTablet;
  const supportsGyro =
    isPhoneOrTablet && typeof window.DeviceOrientationEvent !== 'undefined';

  const orientationEvent = window.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      })
    | undefined;
  const needsIosMotionPermission = Boolean(
    orientationEvent && typeof orientationEvent.requestPermission === 'function'
  );

  const cameraPromptText = isAndroid
    ? `${label} detected — tap Turn On Camera to use your front or rear camera.`
    : isIOS
    ? `${label} detected — tap Turn On Camera and allow camera access to switch front or rear camera.`
    : 'Turn on your camera to show Dr. DoctoMPT what you see (built-in, OBS, or Phone Link).';

  return {
    os,
    isMobile,
    isTablet,
    isPhoneOrTablet,
    supportsGyro,
    needsIosMotionPermission,
    label,
    cameraPromptText,
  };
}
