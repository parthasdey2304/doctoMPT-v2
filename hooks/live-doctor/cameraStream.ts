'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { formatErrorMessage } from '@/lib/error-utils';
import type { LiveDoctorMessage } from './types';

interface UseCameraStreamOptions {
  isConnected: boolean;
  frameIntervalMs: number;
  sessionRef: { current: any };
  appendMessage: (msg: LiveDoctorMessage) => void;
}

export function useCameraStream({
  isConnected,
  frameIntervalMs,
  sessionRef,
  appendMessage,
}: UseCameraStreamOptions) {
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('user');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string>('');
  const [activeCameraLabel, setActiveCameraLabel] = useState<string>('');
  const [cameraSignalState, setCameraSignalState] = useState<'off' | 'checking' | 'live' | 'blank'>('off');
  const [isStreamingFrames, setIsStreamingFrames] = useState(true);
  const [framesSent, setFramesSent] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const signalCheckTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const triedDeviceIdsRef = useRef<Set<string>>(new Set());
  const isFlippingCameraRef = useRef(false);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const frameTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isStreamingFramesRef = useRef(isStreamingFrames);

  useEffect(() => {
    isStreamingFramesRef.current = isStreamingFrames;
  }, [isStreamingFrames]);

  const attachStreamToVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (!el) return;
    const stream = cameraStreamRef.current;
    if (stream && stream.active) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = true;
      el.playsInline = true;
      el.play().catch(() => {});
    } else if (!stream && el.srcObject) {
      el.srcObject = null;
    }
  }, []);

  const clearSignalTimers = useCallback(() => {
    signalCheckTimersRef.current.forEach((t) => clearTimeout(t));
    signalCheckTimersRef.current = [];
  }, []);

  useEffect(() => {
    if (isCameraActive && videoRef.current && cameraStreamRef.current) {
      attachStreamToVideo(videoRef.current);
    }
  }, [isCameraActive, selectedVideoDeviceId, cameraFacingMode, attachStreamToVideo]);

  const captureFrameBase64 = useCallback((maxWidth = 640, quality = 0.72): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    const scale = Math.min(1, maxWidth / video.videoWidth);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }, []);

  const captureFrameWebp = useCallback((maxWidth = 960, quality = 0.85): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    const scale = Math.min(1, maxWidth / video.videoWidth);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (webpUrl && webpUrl.startsWith('data:image/webp')) {
      return webpUrl;
    }
    return canvas.toDataURL('image/jpeg', quality);
  }, []);

  const takeClinicalSnapshot = useCallback(
    (
      reason?: string,
      actor: 'doctor' | 'patient' = 'doctor'
    ): { ok: boolean; caption?: string; dataUrl?: string; reason?: string } => {
      if (!cameraStreamRef.current || !cameraStreamRef.current.active) {
        return { ok: false, reason: 'camera_off' };
      }
      const webpDataUrl = captureFrameWebp(960, 0.85);
      if (!webpDataUrl) {
        return { ok: false, reason: 'no_frame' };
      }
      const caption =
        (reason || '').trim() ||
        (actor === 'doctor' ? 'Clinical examination photo' : 'Camera snapshot');
      const isWebp = webpDataUrl.startsWith('data:image/webp');
      const ts = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      appendMessage({
        id: `ld_snap_${Date.now()}`,
        role: actor,
        kind: 'snapshot',
        text:
          actor === 'doctor'
            ? `Saved photo for examination: ${caption}`
            : caption,
        timestamp: ts,
        imagePreview: webpDataUrl,
        imageFormat: isWebp ? 'webp' : 'jpeg',
        imageCaption: caption,
        source: 'live',
      });

      if (actor === 'patient' && sessionRef.current) {
        try {
          const jpegFrame = captureFrameBase64(768, 0.78);
          if (jpegFrame) {
            const base64Jpeg = jpegFrame.replace(/^data:image\/jpeg;base64,/, '');
            sessionRef.current.sendRealtimeInput({
              video: { data: base64Jpeg, mimeType: 'image/jpeg' },
            });
            setFramesSent((prev) => prev + 1);
          }
        } catch {
          // Socket may be closing
        }
      }

      return { ok: true, caption, dataUrl: webpDataUrl };
    },
    [appendMessage, captureFrameBase64, captureFrameWebp, sessionRef]
  );

  const refreshVideoDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cameras);
      return cameras;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    const isPhoneOrTablet =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');
    setCameraFacingMode(isPhoneOrTablet ? 'environment' : 'user');

    try {
      const savedCameraId = localStorage.getItem('doctompt_live_camera_id');
      if (savedCameraId) setSelectedVideoDeviceId(savedCameraId);
    } catch {
      // Ignore
    }
    void refreshVideoDevices();

    const handleDeviceChange = () => {
      void refreshVideoDevices();
    };
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };
    }
  }, [refreshVideoDevices]);

  const sampleVideoHasLiveSignal = useCallback((): boolean => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return false;
    }
    try {
      const probe = document.createElement('canvas');
      probe.width = 32;
      probe.height = 18;
      const pCtx = probe.getContext('2d', { willReadFrequently: true });
      if (!pCtx) return true;
      pCtx.drawImage(video, 0, 0, 32, 18);
      const data = pCtx.getImageData(0, 0, 32, 18).data;
      let sum = 0;
      let min = 255;
      let max = 0;
      for (let i = 0; i < data.length; i += 4) {
        const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        sum += luma;
        if (luma < min) min = luma;
        if (luma > max) max = luma;
      }
      return sum / (32 * 18) > 2.5 || max - min > 6;
    } catch {
      return true;
    }
  }, []);

  const pickPreferredDesktopCamera = useCallback(
    (cameras: MediaDeviceInfo[], excludeIds: Set<string>): MediaDeviceInfo | undefined => {
      const available = cameras.filter((c) => c.deviceId && !excludeIds.has(c.deviceId));
      if (available.length === 0) return undefined;
      const isVirtual = (label: string) =>
        /obs|virtual|snap|manycam|broadcast|droidcam|iriun|phone link|link to windows|camo/i.test(
          label
        );
      const isBuiltIn = (label: string) =>
        /integrated|internal|built-?in|facetime|webcam|hd camera|hp |dell |lenovo |asus |acer |surface |front/i.test(
          label
        );
      return (
        available.find((c) => isBuiltIn(c.label) && !isVirtual(c.label)) ||
        available.find((c) => c.label && !isVirtual(c.label)) ||
        available[0]
      );
    },
    []
  );

  const startCamera = useCallback(
    async (
      facing: 'environment' | 'user' = cameraFacingMode,
      explicitDeviceId?: string,
      isAutoFallback = false
    ): Promise<boolean> => {
      setCameraError(null);
      clearSignalTimers();
      if (!isAutoFallback) triedDeviceIdsRef.current.clear();

      try {
        const hadStream = Boolean(cameraStreamRef.current);
        if (cameraStreamRef.current) {
          cameraStreamRef.current.getTracks().forEach((t) => t.stop());
          cameraStreamRef.current = null;
        }
        if (hadStream) {
          await new Promise((resolve) => setTimeout(resolve, 220));
        }

        const isDesktop =
          typeof navigator !== 'undefined' &&
          !/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');

        let deviceIdToUse =
          explicitDeviceId !== undefined ? explicitDeviceId : selectedVideoDeviceId;

        if (isDesktop && !deviceIdToUse && explicitDeviceId === undefined) {
          const existingCams = await refreshVideoDevices();
          const preferred = pickPreferredDesktopCamera(existingCams, triedDeviceIdsRef.current);
          if (preferred?.deviceId) deviceIdToUse = preferred.deviceId;
        }

        const buildConstraints = (
          useExactFacing: boolean,
          devId: string
        ): MediaTrackConstraints => {
          const c: MediaTrackConstraints = isDesktop
            ? { width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 720 }, height: { ideal: 1280 } };
          if (devId) c.deviceId = { exact: devId };
          else if (isDesktop) c.facingMode = { ideal: 'user' };
          else c.facingMode = useExactFacing ? { exact: facing } : { ideal: facing };
          return c;
        };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: buildConstraints(!isDesktop && !deviceIdToUse, deviceIdToUse),
            audio: false,
          });
        } catch (firstErr) {
          if (!isDesktop && deviceIdToUse) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: deviceIdToUse } },
              audio: false,
            });
          } else if (!isDesktop && !deviceIdToUse) {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facing } },
                audio: false,
              });
            } catch {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: facing },
                audio: false,
              });
            }
          } else {
            throw firstErr;
          }
        }

        cameraStreamRef.current = stream;
        const activeTrack = stream.getVideoTracks()[0];
        const settings = activeTrack?.getSettings?.();
        const activeDeviceId = settings?.deviceId || deviceIdToUse || '';
        const label = activeTrack?.label || (isDesktop ? 'Laptop Camera' : 'Camera');
        const reportedFacing =
          settings?.facingMode === 'user' || settings?.facingMode === 'environment'
            ? settings.facingMode
            : /front|user|selfie/i.test(label)
            ? 'user'
            : /back|rear|environment/i.test(label)
            ? 'environment'
            : facing;

        if (activeDeviceId) {
          triedDeviceIdsRef.current.add(activeDeviceId);
          setSelectedVideoDeviceId(activeDeviceId);
        }
        setActiveCameraLabel(label);
        setCameraSignalState('checking');
        setIsCameraActive(true);
        setCameraFacingMode(reportedFacing);
        attachStreamToVideo(videoRef.current);

        const updatedCams = await refreshVideoDevices();
        const verifySignal = async (attempt: number) => {
          if (cameraStreamRef.current !== stream) return;
          attachStreamToVideo(videoRef.current);
          if (sampleVideoHasLiveSignal()) {
            setCameraSignalState('live');
            return;
          }
          if (attempt < 3) {
            signalCheckTimersRef.current.push(
              setTimeout(() => void verifySignal(attempt + 1), 650)
            );
            return;
          }
          if (isDesktop) {
            const nextCam = pickPreferredDesktopCamera(updatedCams, triedDeviceIdsRef.current);
            if (nextCam?.deviceId && !triedDeviceIdsRef.current.has(nextCam.deviceId)) {
              await startCamera(facing, nextCam.deviceId, true);
              return;
            }
          }
          setCameraSignalState('blank');
        };
        signalCheckTimersRef.current.push(setTimeout(() => void verifySignal(1), 500));
        return true;
      } catch (err: unknown) {
        if (explicitDeviceId === undefined && selectedVideoDeviceId) {
          setSelectedVideoDeviceId('');
          try {
            localStorage.removeItem('doctompt_live_camera_id');
          } catch {
            // Ignore
          }
          return startCamera(facing, '', true);
        }
        setCameraError(
          formatErrorMessage(err) ||
            'Could not access camera. Please allow camera permission in your browser.'
        );
        setCameraSignalState('off');
        setIsCameraActive(false);
        return false;
      }
    },
    [
      attachStreamToVideo,
      cameraFacingMode,
      clearSignalTimers,
      pickPreferredDesktopCamera,
      refreshVideoDevices,
      sampleVideoHasLiveSignal,
      selectedVideoDeviceId,
    ]
  );

  const stopCamera = useCallback(() => {
    clearSignalTimers();
    if (frameTimerRef.current) {
      clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setActiveCameraLabel('');
    setCameraSignalState('off');
    setIsCameraActive(false);
  }, [clearSignalTimers]);

  const tryNextCamera = useCallback(async () => {
    const cams = await refreshVideoDevices();
    if (cams.length <= 1) {
      await startCamera(cameraFacingMode, '');
      return;
    }
    const currentIdx = cams.findIndex((c) => c.deviceId === selectedVideoDeviceId);
    const nextCam = cams[(currentIdx + 1) % cams.length];
    if (nextCam?.deviceId) {
      setSelectedVideoDeviceId(nextCam.deviceId);
      try {
        localStorage.setItem('doctompt_live_camera_id', nextCam.deviceId);
      } catch {
        // Ignore
      }
      await startCamera(cameraFacingMode, nextCam.deviceId);
    }
  }, [cameraFacingMode, refreshVideoDevices, selectedVideoDeviceId, startCamera]);

  const flipCamera = useCallback(async () => {
    if (isFlippingCameraRef.current) return;
    isFlippingCameraRef.current = true;
    try {
      const currentTrack = cameraStreamRef.current?.getVideoTracks?.()[0];
      const currentSettings = currentTrack?.getSettings?.();
      const currentLabel = currentTrack?.label || '';
      const prevDeviceId = currentSettings?.deviceId || selectedVideoDeviceId || '';
      const prevFacing: 'user' | 'environment' =
        currentSettings?.facingMode === 'user' || currentSettings?.facingMode === 'environment'
          ? currentSettings.facingMode
          : /front|user|selfie|face/i.test(currentLabel)
          ? 'user'
          : /back|rear|environment|world|main/i.test(currentLabel)
          ? 'environment'
          : cameraFacingMode;

      const nextFacing = prevFacing === 'environment' ? 'user' : 'environment';
      const cams = await refreshVideoDevices();
      const targetPattern =
        nextFacing === 'user'
          ? /front|user|selfie|face/i
          : /back|rear|environment|world|main/i;

      const matchingByLabel = cams.find(
        (c) => c.deviceId && c.deviceId !== prevDeviceId && targetPattern.test(c.label || '')
      );
      const otherCam = cams.find(
        (c) => c.deviceId && c.deviceId !== prevDeviceId && c.deviceId !== matchingByLabel?.deviceId
      );

      setSelectedVideoDeviceId('');
      try {
        localStorage.removeItem('doctompt_live_camera_id');
      } catch {
        // Ignore
      }

      const candidates: string[] = [];
      const seen = new Set<string>();
      for (const id of [matchingByLabel?.deviceId, '', otherCam?.deviceId]) {
        if (id !== undefined && !seen.has(id)) {
          seen.add(id);
          candidates.push(id);
        }
      }
      for (const candidateId of candidates) {
        const ok = await startCamera(nextFacing, candidateId, candidateId !== candidates[0]);
        if (ok) return;
      }
      if (prevDeviceId || prevFacing) {
        await startCamera(prevFacing, prevDeviceId, true);
      }
    } finally {
      isFlippingCameraRef.current = false;
    }
  }, [cameraFacingMode, refreshVideoDevices, selectedVideoDeviceId, startCamera]);

  const selectCamera = useCallback(
    async (deviceId: string) => {
      setSelectedVideoDeviceId(deviceId);
      try {
        if (deviceId) localStorage.setItem('doctompt_live_camera_id', deviceId);
        else localStorage.removeItem('doctompt_live_camera_id');
      } catch {
        // Ignore
      }
      await startCamera(cameraFacingMode, deviceId);
    },
    [cameraFacingMode, startCamera]
  );

  useEffect(() => {
    if (frameTimerRef.current) {
      clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (!isConnected || !isCameraActive) return;

    const sendFrame = () => {
      if (!isStreamingFramesRef.current || !sessionRef.current) return;
      const dataUrl = captureFrameBase64(512, 0.65);
      if (!dataUrl) return;
      const base64Jpeg = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
      try {
        sessionRef.current.sendRealtimeInput({
          video: { data: base64Jpeg, mimeType: 'image/jpeg' },
        });
        setFramesSent((prev) => prev + 1);
      } catch {
        // Socket closing
      }
    };

    const initialTimeout = setTimeout(sendFrame, 350);
    frameTimerRef.current = setInterval(sendFrame, Math.max(500, frameIntervalMs));

    return () => {
      clearTimeout(initialTimeout);
      if (frameTimerRef.current) {
        clearInterval(frameTimerRef.current);
        frameTimerRef.current = null;
      }
    };
  }, [isConnected, isCameraActive, frameIntervalMs, captureFrameBase64, sessionRef]);

  return {
    videoRef,
    attachStreamToVideo,
    isCameraActive,
    cameraFacingMode,
    videoDevices,
    selectedVideoDeviceId,
    activeCameraLabel,
    cameraSignalState,
    cameraError,
    isStreamingFrames,
    setIsStreamingFrames,
    framesSent,
    setFramesSent,
    startCamera,
    stopCamera,
    flipCamera,
    selectCamera,
    tryNextCamera,
    refreshVideoDevices,
    captureFrameBase64,
    captureFrameWebp,
    takeClinicalSnapshot,
  };
}
