import { requestJson } from "../api/client";
import useAuthStore from "../stores/authStore";
import useLotAlertStore, { lotAlertKey } from "../stores/lotAlertStore";

let pollTimer = null;
let generation = 0;
export const startLotAlertPolling = () => {
  if (pollTimer) return;
  const currentGeneration = ++generation;
  let running = false;
  const run = async () => {
    const auth = useAuthStore.getState();
    if (running || !auth.isAuthenticated || !auth.accessToken) return;
    const scope = `${auth.user?.tenantId}:${auth.user?.id}`;
    running = true;
    try {
      const payload = await requestJson("/api/admin-dashboard", {token:auth.accessToken});
      const latest = useAuthStore.getState();
      if (currentGeneration !== generation || !latest.isAuthenticated || scope !== `${latest.user?.tenantId}:${latest.user?.id}`) return;
      const alerts = Array.isArray(payload.expiryAlerts) ? payload.expiryAlerts : [];
      const keys = Array.isArray(payload.expiryAlertKeys) ? payload.expiryAlertKeys : alerts.map(lotAlertKey);
      useLotAlertStore.getState().receive(scope, keys, payload.expirySummary || {});
    } catch { /* Polling best-effort only. */ }
    finally { running = false; }
  };
  run();
  pollTimer = window.setInterval(run, 60000);
};
export const stopLotAlertPolling = () => {
  generation++;
  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = null;
  useLotAlertStore.getState().reset();
};
