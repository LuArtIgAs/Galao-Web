import { useEffect, useRef, useState } from "react";
import { DetailsSheet } from "@/components/DetailsSheet";
import { FloatingChrome } from "@/components/FloatingChrome";
import { GallonHero } from "@/components/GallonHero";
import { SettingsDialog } from "@/components/SettingsDialog";
import { WaterRefractBackground } from "@/components/WaterRefractBackground";
import { useGalaoMqtt } from "@/hooks/useGalaoMqtt";

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );
  const trackRef = useRef<HTMLDivElement | null>(null);

  const {
    settings,
    persistSettings,
    theme,
    setTheme,
    mqttState,
    devices,
    selectedDevice,
    deviceStates,
    discoveredDevices,
    selectDevice,
    addDevice,
    removeDevice,
    espOnline,
    espIp,
    espMac,
    espWifiSsid,
    espFw,
    telemetry,
    lastValidLiters,
    history,
    eventLog,
    alertAckForLevel,
    acknowledgeLowAlert,
    clearHistory,
    clearEventLog,
    connectMqtt,
    disconnectMqtt,
    sendCommand,
    identifyDevice,
    stagePaletteKey,
    waterPaused,
    setWaterPaused,
  } = useGalaoMqtt();

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMqChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onMqChange);

    let rafId = 0;
    const updateProgress = () => {
      rafId = 0;
      const track = trackRef.current;
      if (!track) return;
      const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
      const next = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      setScrollProgress(next);
    };

    const scheduleUpdate = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(updateProgress);
      }
    };

    updateProgress();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      mq.removeEventListener("change", onMqChange);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, []);

  const blurOpacity = Math.min(1, scrollProgress * 1.45);

  return (
    <>
      <WaterRefractBackground
        stagePaletteKey={stagePaletteKey}
        theme={theme}
        paused={waterPaused}
        rippleOnClick={settings.rippleOnClick}
        rippleOnHover={settings.rippleOnHover}
      />

      <FloatingChrome
        mqttState={mqttState}
        espOnline={espOnline}
        espIp={espIp}
        devices={devices}
        selectedDevice={selectedDevice}
        deviceStates={deviceStates}
        discoveredDevices={discoveredDevices}
        alertThreshold={settings.alertThreshold}
        onSelectDevice={selectDevice}
        onAddDevice={addDevice}
        onRemoveDevice={removeDevice}
        onIdentifyPrefix={identifyDevice}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main id="main">
        <h1 className="sr-only">Monitoramento do galão de água de 20 litros</h1>

        <div ref={trackRef} className="relative min-h-[220dvh]">
          <div className="sticky top-0 h-dvh w-full overflow-hidden">
            {/* Desfoque suave sobre a pagina principal quando os cards aparecem */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 bg-background/18 backdrop-blur-[10px] dark:bg-slate-950/28"
              style={{ opacity: blurOpacity }}
            />

            <GallonHero
              telemetry={telemetry}
              stagePaletteKey={stagePaletteKey}
              alertThreshold={settings.alertThreshold}
              alertAckForLevel={alertAckForLevel}
              onAcknowledgeLowAlert={acknowledgeLowAlert}
              scrollProgress={scrollProgress}
              reducedMotion={reducedMotion}
            />

            <DetailsSheet
              telemetry={telemetry}
              lastValidLiters={lastValidLiters}
              history={history}
              eventLog={eventLog}
              alertThreshold={settings.alertThreshold}
              theme={theme}
              onClearHistory={clearHistory}
              onClearLog={clearEventLog}
              scrollProgress={scrollProgress}
              reducedMotion={reducedMotion}
            />
          </div>
        </div>
      </main>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        selectedDevice={selectedDevice}
        espOnline={espOnline}
        espMac={espMac}
        espWifiSsid={espWifiSsid}
        espFw={espFw}
        onSaveSettings={persistSettings}
        telemetry={telemetry}
        theme={theme}
        onThemeChange={setTheme}
        waterPaused={waterPaused}
        onToggleWaterPaused={() => setWaterPaused((p) => !p)}
        onSendCommand={sendCommand}
        onIdentifyDevice={() =>
          identifyDevice(selectedDevice.topicPrefix, selectedDevice.id)
        }
        onReconnectMqtt={connectMqtt}
        onDisconnectMqtt={() => disconnectMqtt(false)}
      />
    </>
  );
}

export default App;
