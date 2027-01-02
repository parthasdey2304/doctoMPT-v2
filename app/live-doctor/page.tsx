'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { AlertCircle, Check, Volume2, X } from 'lucide-react';
import { DoctorChatPanel } from '@/components/live-doctor/DoctorChatPanel';
import { LiveDoctorHeader } from '@/components/live-doctor/LiveDoctorHeader';
import { LiveDoctorSettingsModal } from '@/components/live-doctor/LiveDoctorSettingsModal';
import { LiveDoctorStage } from '@/components/live-doctor/LiveDoctorStage';
import { PhotoLightbox } from '@/components/live-doctor/PhotoLightbox';
import { useLiveDoctorWorkspace } from '@/components/live-doctor/useLiveDoctorWorkspace';
import { VerifiedOcrReviewModal } from '@/components/ocr/VerifiedOcrReviewModal';

const LivePrescriptionCard = dynamic(
  () => import('@/components/LivePrescriptionCard').then((m) => m.LivePrescriptionCard),
  { ssr: false }
);
const LiveOcrModal = dynamic(
  () => import('@/components/LiveOcrModal').then((m) => m.LiveOcrModal),
  { ssr: false }
);

export default function LiveDoctorPage() {
  const ws = useLiveDoctorWorkspace();
  const { live } = ws;

  const downloadFile = (src: string, caption: string, format: string) => {
    const link = document.createElement('a');
    link.href = src;
    link.download = `${caption.replace(/\s+/g, '-').toLowerCase()}.${format}`;
    link.click();
  };

  const renderChatPanel = (isMobileOverlay: boolean) => (
    <DoctorChatPanel
      isMobileOverlay={isMobileOverlay}
      messages={live.messages}
      messagesEndRef={isMobileOverlay ? ws.mobileMessagesEndRef : ws.desktopMessagesEndRef}
      isAnalyzingSnapshot={live.isAnalyzingSnapshot}
      isCameraActive={live.isCameraActive}
      isGeneratingPrescription={ws.isGeneratingPrescription}
      isDictating={live.isDictating}
      speakRepliesInVisionMode={live.speakRepliesInVisionMode}
      questionInput={ws.questionInput}
      scanningOcrTarget={ws.scanningOcrTarget}
      inlineOcrError={ws.inlineOcrError}
      scannedRxCount={ws.scannedRxCount}
      scannedLabCount={ws.scannedLabCount}
      patientContext={ws.patientContext}
      triageTier={ws.triageTier}
      safetyAlerts={ws.safetyAlerts}
      citations={ws.citations}
      pendingDraftConfirmation={live.pendingDraftConfirmation}
      onChangePatientContext={ws.setPatientContext}
      onHidePanel={() =>
        isMobileOverlay ? ws.setShowMobileLogs(false) : ws.setShowDesktopLogs(false)
      }
      onRequestDraftConfirmation={() =>
        live.requestDraftConfirmation('User requested draft clinical summary')
      }
      onConfirmDraftGeneration={live.confirmDraftGeneration}
      onDismissDraftConfirmation={live.dismissDraftConfirmation}
      onToggleSpeakReplies={() => {
        if (live.speakRepliesInVisionMode) live.stopLocalSpeech();
        live.setSpeakRepliesInVisionMode((p) => !p);
      }}
      onClearMessages={() => live.setMessages([])}
      onTriggerDirectOcrUpload={(t) => {
        ws.inlineOcrTargetRef.current = t;
        ws.setInlineOcrError(null);
        ws.inlineOcrInputRef.current?.click();
      }}
      onOpenOcrModal={() => ws.setShowOcrModal(true)}
      onChangeQuestionInput={ws.setQuestionInput}
      onToggleDictation={async () => {
        if (live.isDictating) {
          const { text } = live.stopDictation(true);
          ws.setQuestionInput('');
          if (text) {
            ws.setHasStartedConversation(true);
            await live.askWithVision(text);
          }
        } else {
          ws.setHasStartedConversation(true);
          live.startDictation((t) => ws.setQuestionInput(t));
        }
      }}
      onSnapAndShow={async () => {
        ws.setHasStartedConversation(true);
        if (!live.isCameraActive) {
          const ok = await live.startCamera(live.cameraFacingMode);
          if (!ok) return;
        }
        await live.askWithVision(ws.questionInput.trim() || 'Please examine what I am showing you.');
        ws.setQuestionInput('');
      }}
      onSendQuestion={async (e) => {
        if (e) e.preventDefault();
        const q = ws.questionInput.trim();
        if (!q && !live.isCameraActive) return;
        ws.setHasStartedConversation(true);
        ws.setQuestionInput('');
        await live.askWithVision(q || 'Please examine what I am showing you.');
      }}
      onQuickPrompt={(prompt) => {
        ws.setHasStartedConversation(true);
        void live.askWithVision(prompt);
      }}
      onTurnOnCamera={() => {
        ws.setShowMobileLogs(false);
        void live.startCamera(live.cameraFacingMode);
      }}
      onOpenPrescription={(rx) => {
        ws.setPrescription(rx);
        ws.setShowMobileLogs(false);
        ws.setShowPrescriptionModal(true);
      }}
      onDownloadPdf={async (rx) => {
        const { generatePrescriptionPdf } = await import('@/lib/prescription-pdf');
        generatePrescriptionPdf(rx, true);
      }}
      onOpenLightbox={ws.setLightboxImage}
      onDownloadImage={downloadFile}
    />
  );

  return (
    <div className="fixed inset-0 w-full h-full overflow-hidden flex flex-col bg-slate-50 dark:bg-[#09090b] text-slate-900 dark:text-neutral-100">
      <input
        ref={ws.fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async () => {
            if (typeof reader.result === 'string') {
              ws.setHasStartedConversation(true);
              await live.askWithVision(
                ws.questionInput.trim() || 'Please examine this photo.',
                reader.result,
                file.type || 'image/jpeg'
              );
              ws.setQuestionInput('');
            }
          };
          reader.readAsDataURL(file);
          e.target.value = '';
        }}
      />
      <input
        ref={ws.inlineOcrInputRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,image/bmp,image/tiff"
        className="hidden"
        onChange={ws.handleInlineOcrUpload}
      />

      <LiveDoctorHeader
        uiStage={ws.uiStage}
        isMobileViewport={ws.isMobileViewport}
        showDesktopLogs={ws.showDesktopLogs}
        messageCount={live.messages.length}
        theme={ws.theme}
        onShowChat={() =>
          ws.isMobileViewport ? ws.setShowMobileLogs(true) : ws.setShowDesktopLogs(true)
        }
        onToggleTheme={() => {
          const next = ws.theme === 'light' ? 'dark' : 'light';
          ws.setTheme(next);
          document.documentElement.classList.toggle('dark', next === 'dark');
          try {
            localStorage.setItem('doctompt_theme', next);
          } catch {}
        }}
        onOpenSettings={() => ws.setShowSettingsModal(true)}
      />

      {live.audioPlaybackBlocked && (
        <button
          type="button"
          onClick={live.ensurePlaybackAudioContext}
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-amber-500 text-slate-950 text-xs font-bold shadow-2xl cursor-pointer animate-pulse"
        >
          <Volume2 className="w-4 h-4" />
          <span>Tap to enable audio</span>
        </button>
      )}

      {(live.errorText || live.cameraError) && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 max-w-md w-[calc(100%-2rem)] flex items-start justify-between gap-3 px-4 py-2.5 rounded-2xl border border-amber-300 bg-amber-50/95 dark:bg-amber-950/95 text-amber-900 dark:text-amber-100 text-xs shadow-lg">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{live.cameraError || live.errorText}</span>
          </div>
          <button type="button" onClick={() => live.setErrorText(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <main className="flex-1 min-h-0 w-full relative overflow-hidden">
        <LiveDoctorStage
          uiStage={ws.uiStage}
          isMobileViewport={ws.isMobileViewport}
          showDesktopLogs={ws.showDesktopLogs}
          isConnected={live.isConnected}
          isConnecting={live.isConnecting}
          isAnalyzingSnapshot={live.isAnalyzingSnapshot}
          isMuted={live.isMuted}
          isCameraActive={live.isCameraActive}
          isDoctorSpeaking={live.visualState === 'speaking'}
          isDoctorListening={live.visualState === 'listening'}
          statusText={live.statusText}
          cameraFacingMode={live.cameraFacingMode}
          videoDevices={live.videoDevices}
          selectedVideoDeviceId={live.selectedVideoDeviceId}
          activeCameraLabel={live.activeCameraLabel}
          cameraSignalState={live.cameraSignalState}
          isStreamingFrames={live.isStreamingFrames}
          frameIntervalMs={ws.frameIntervalMs}
          micLevel={live.micLevel}
          speakerLevel={live.speakerLevel}
          audioPlaybackBlocked={live.audioPlaybackBlocked}
          latestDoctorCaption={ws.latestDoctorCaption}
          gyroTilt={ws.gyroTilt}
          gyroActive={ws.gyroActive}
          needsIosMotionPermission={ws.deviceInfo.needsIosMotionPermission}
          getMouthPose={live.getMouthPose}
          attachStreamToVideo={live.attachStreamToVideo}
          onStartConversation={async () => {
            ws.setHasStartedConversation(true);
            ws.setShowDesktopLogs(true);
            await live.connectLive();
          }}
          onRequestIosMotionPermission={() => {
            const devEv = window.DeviceOrientationEvent as unknown as {
              requestPermission?: () => Promise<'granted' | 'denied'>;
            };
            if (devEv?.requestPermission) {
              void devEv.requestPermission().then((r) => {
                if (r === 'granted') ws.attachGyroListener();
              });
            }
          }}
          onStartCamera={() => void live.startCamera(live.cameraFacingMode)}
          onStopCamera={live.stopCamera}
          onFlipCamera={() => void live.flipCamera()}
          onSelectCamera={live.selectCamera}
          onTryNextCamera={() => void live.tryNextCamera()}
          onRefreshVideoDevices={() => void live.refreshVideoDevices()}
          onToggleMute={live.toggleMute}
          onToggleStreamingFrames={() => live.setIsStreamingFrames((p) => !p)}
          onConnectLive={() => void live.connectLive()}
          onDisconnectLive={() => live.disconnectLive()}
          onEnsureAudio={live.ensurePlaybackAudioContext}
          onSnapAndShow={() => {
            ws.setHasStartedConversation(true);
            void live.askWithVision(ws.questionInput.trim() || 'Please examine what I am showing you.');
          }}
          onSaveManualSnapshot={() => {
            const r = live.takeClinicalSnapshot('Camera snapshot saved', 'patient');
            if (r.ok) {
              ws.setSnapshotNotice('Saved .webp photo to Clinical Chat');
              setTimeout(() => ws.setSnapshotNotice(null), 2400);
            }
          }}
          onTriggerFileUpload={() => ws.fileInputRef.current?.click()}
          desktopPanelSlot={renderChatPanel(false)}
        />
      </main>

      {ws.snapshotNotice && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-slate-900/90 text-white text-xs font-semibold flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span>{ws.snapshotNotice}</span>
        </div>
      )}

      {ws.showMobileLogs && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col w-full h-full bg-white dark:bg-[#0c0c0f]">
          {renderChatPanel(true)}
        </div>
      )}

      <PhotoLightbox
        image={ws.lightboxImage}
        onDownload={downloadFile}
        onClose={() => ws.setLightboxImage(null)}
      />

      {ws.pendingOcrReview && (
        <VerifiedOcrReviewModal
          ocrResult={ws.pendingOcrReview.result}
          encounterId={ws.encounterId}
          mediaPreviewUrl={ws.pendingOcrReview.previewUrl}
          filename={ws.pendingOcrReview.filename}
          onConfirmed={ws.handleOcrConfirmed}
          onRejected={() => ws.setPendingOcrReview(null)}
          onClose={() => ws.setPendingOcrReview(null)}
        />
      )}

      {ws.showOcrModal && (
        <LiveOcrModal
          encounterId={ws.encounterId}
          patientId={ws.patientContext.patientId}
          onOcrConfirmed={ws.handleOcrConfirmed}
          onClose={() => ws.setShowOcrModal(false)}
        />
      )}

      {ws.showPrescriptionModal && (
        <LivePrescriptionCard
          prescription={ws.prescription}
          isGenerating={ws.isGeneratingPrescription}
          error={ws.prescriptionError}
          savedMessage={ws.savedSuccessMessage}
          isSavingToDb={ws.isSavingToDb}
          canGenerate={live.messages.length > 0}
          onGenerate={() => void ws.handleGenerateDraftSummary()}
          onStartNew={() => {
            ws.setPrescription(null);
            ws.setActiveDraft(null);
            ws.setEncounterId(ws.createEncounterId());
            live.setMessages([]);
            ws.setShowPrescriptionModal(false);
            live.stopCamera();
            live.resetSessionResumption();
            live.disconnectLive(true, true);
            ws.setHasStartedConversation(false);
          }}
          onSaveToDb={() => void ws.handleSaveToDatabase()}
          onClose={() => ws.setShowPrescriptionModal(false)}
        />
      )}

      <LiveDoctorSettingsModal
        open={ws.showSettingsModal}
        draftApiKey={ws.draftApiKey}
        frameIntervalMs={ws.frameIntervalMs}
        selectedLanguage={ws.selectedLanguage}
        onChangeDraftApiKey={ws.setDraftApiKey}
        onChangeFrameInterval={ws.setFrameIntervalMs}
        onChangeLanguage={(lang) => {
          ws.setSelectedLanguage(lang);
          try {
            localStorage.setItem('doctor_language', lang);
          } catch {}
        }}
        onSave={() => {
          const trimmed = ws.draftApiKey.trim();
          ws.setApiKey(trimmed);
          try {
            if (trimmed) localStorage.setItem('gemini_api_key', trimmed);
            else localStorage.removeItem('gemini_api_key');
          } catch {}
          ws.setShowSettingsModal(false);
        }}
        onClose={() => ws.setShowSettingsModal(false)}
      />
    </div>
  );
}
