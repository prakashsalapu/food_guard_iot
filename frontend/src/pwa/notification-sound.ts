import { claimNotification, isFreshNotification, isLiveNotification, readSoundPreference, saveSoundPreference, soundPreferenceKey } from './notification-state';

let enabled = true;
let audio: AudioContext | undefined;
let installed = false;
let preferencesReady: Promise<void> | undefined;
let lastChime = 0;
const playing = new Set<OscillatorNode>();
const observed = new Map<string, number>();
function stopChime() {
  for (const oscillator of playing) { try { oscillator.stop(); } catch { /* Already ended. */ } }
  playing.clear();
}
export function notificationSoundEnabled() {
  try { const saved = localStorage.getItem(soundPreferenceKey); return saved === null ? enabled : saved !== 'false'; } catch { return enabled; }
}
export async function setNotificationSound(enabledValue: boolean) {
  if (!enabledValue) { stopChime(); void audio?.suspend().catch(() => {}); }
  await preferencesReady;
  // The worker must receive this preference too, including while the app is closed.
  await saveSoundPreference(enabledValue);
  enabled = enabledValue;
  try { localStorage.setItem(soundPreferenceKey, String(enabledValue)); } catch { /* IndexedDB remains persistent. */ }
  window.dispatchEvent(new Event('foodguard-notification-sound-change'));
}
export function unlockNotificationAudio(explicitEnable = false) {
  if (!explicitEnable && !notificationSoundEnabled()) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  try {
    const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient';
    audio ??= new Audio();
    // Call only from a trusted gesture; never queue an old notification for later playback.
    if (audio.state !== 'running') void audio.resume().catch(() => {});
  } catch { /* Unsupported or blocked audio must not affect notifications. */ }
}
export function installNotificationAudio() {
  if (installed) return;
  installed = true;
  preferencesReady = (async () => {
    const saved = await readSoundPreference();
    // IndexedDB is authoritative, including when localStorage is blocked.
    if (saved !== undefined) {
      enabled = saved;
      try { localStorage.setItem(soundPreferenceKey, String(saved)); } catch { /* Browser storage may be restricted. */ }
    } else await saveSoundPreference(notificationSoundEnabled());
    window.dispatchEvent(new Event('foodguard-notification-sound-change'));
  })().catch(() => { enabled = false; });
  const unlock = (event: Event) => { if (event.isTrusted) unlockNotificationAudio(); };
  window.addEventListener('pointerup', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { stopChime(); void audio?.suspend().catch(() => {}); }
    // Resume on the next user gesture, which satisfies browser autoplay rules.
  });
  window.addEventListener('storage', event => {
    if (event.key === soundPreferenceKey && !notificationSoundEnabled()) { stopChime(); void audio?.suspend().catch(() => {}); }
  });
}
export async function soundForNotification(value: unknown, ownerId: string, since: number, stillCurrent: () => boolean) {
  if (!isLiveNotification(value) || value.ownerId !== ownerId || !isFreshNotification(value, since) || document.visibilityState !== 'visible') return;
  const key = `${ownerId}:${value.eventId}`;
  if (observed.has(key)) return;
  observed.set(key, Date.now());
  if (observed.size > 1000) observed.delete(observed.keys().next().value!);
  // Never queue an event while audio is locked. Another unlocked tab can still claim it.
  if (!notificationSoundEnabled() || !audio || audio.state !== 'running' ||
    !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    await preferencesReady;
    const claim = await claimNotification(value);
    const preference = await readSoundPreference();
    if (!claim.sound || !preference || !stillCurrent() || !isFreshNotification(value, since) || !notificationSoundEnabled() ||
      document.visibilityState !== 'visible' || audio.state !== 'running' ||
      !('Notification' in window) || Notification.permission !== 'granted') return;
    const critical = value.severity === 'CRITICAL';
    // Coalesce normal bursts without suppressing a newly arriving safety warning.
    if (!critical && Date.now() - lastChime < 750) return;
    if (critical) stopChime();
    lastChime = Date.now();
    const context = audio;
    const start = context.currentTime;
    const notes = critical ? [880, 660, 880] : [660, 880];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * (critical ? 0.18 : 0.12);
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(critical ? 0.075 : 0.045, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      oscillator.connect(gain);
      gain.connect(context.destination);
      playing.add(oscillator);
      oscillator.onended = () => { playing.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(at);
      oscillator.stop(at + 0.18);
    });
  } catch { /* Fail quiet when storage, audio or platform permissions are unavailable. */ }
}
