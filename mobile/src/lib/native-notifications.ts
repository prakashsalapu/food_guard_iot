import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import { parseNativePush, taskPushData } from './native-push-data';

const task = 'foodguard.notifications.v1';
const registrationKey = 'foodguard.push.device.v1';
const ledgerKey = 'foodguard.push.events.v1';
const soundKey = 'foodguard.notification.sound.v1';
type Ledger = { owner: string; events: [string, number][] };
let queue = Promise.resolve();
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.then(() => {}, () => {});
  return result;
}
async function readLedger(owner: string): Promise<Ledger> {
  try {
    const value = JSON.parse(await SecureStore.getItemAsync(ledgerKey) ?? 'null') as Ledger | null;
    if (value?.owner === owner && Array.isArray(value.events)) return value;
  } catch { /* Start a new bounded ledger. */ }
  return { owner, events: [] };
}
async function saveEvent(ledger: Ledger, event: string, flag: number) {
  const previous = ledger.events.find(row => row[0] === event)?.[1] ?? 0;
  ledger.events = [...ledger.events.filter(row => row[0] !== event), [event, previous | flag] as [string, number]].slice(-32);
  await SecureStore.setItemAsync(ledgerKey, JSON.stringify(ledger));
}
export function claimNativeNotificationSound(owner: string, event: string): Promise<boolean> {
  return serialized(async () => {
    const ledger = await readLedger(owner);
    if ((ledger.events.find(row => row[0] === event)?.[1] ?? 0) & 2) return false;
    await saveEvent(ledger, event, 2);
    return true;
  });
}
export async function ensureNativeNotificationChannels() {
  if (Platform.OS !== 'android') return;
  await Promise.all([
    Notifications.setNotificationChannelAsync('foodguard-normal-v1', { name: 'FoodGuard updates', importance: AndroidImportance.HIGH, sound: 'notification_normal.wav', lockscreenVisibility: AndroidNotificationVisibility.PRIVATE }),
    Notifications.setNotificationChannelAsync('foodguard-critical-v1', { name: 'Delivery safety alerts', importance: AndroidImportance.HIGH, sound: 'notification_critical.wav', lockscreenVisibility: AndroidNotificationVisibility.PRIVATE }),
    Notifications.setNotificationChannelAsync('foodguard-silent-v1', { name: 'Silent FoodGuard updates', importance: AndroidImportance.DEFAULT, sound: null, enableVibrate: false, lockscreenVisibility: AndroidNotificationVisibility.PRIVATE }),
  ]);
}
export function presentNativePush(value: unknown): Promise<void> {
  return serialized(async () => {
    const push = parseNativePush(value);
    if (!push || Platform.OS !== 'android') return;
    const raw = await SecureStore.getItemAsync(registrationKey);
    if (!raw || !(await SecureStore.getItemAsync('foodguard.refresh.v1'))) return;
    const registration = JSON.parse(raw) as { owner?: string };
    if (registration.owner !== push.ownerId || !(await Notifications.getPermissionsAsync()).granted) return;
    const ledger = await readLedger(push.ownerId);
    const flags = ledger.events.find(row => row[0] === push.eventId)?.[1] ?? 0;
    if (flags & 1) return;
    const sound = await SecureStore.getItemAsync(soundKey) !== 'false' && !(flags & 2);
    const tone = push.severity === 'CRITICAL' ? 'critical' : 'normal';
    await ensureNativeNotificationChannels();
    if (await SecureStore.getItemAsync(registrationKey) !== raw) return;
    await Notifications.scheduleNotificationAsync({
      identifier: `foodguard-${push.ownerId}-${push.eventId}`,
      content: { title: typeof push.title === 'string' ? push.title.slice(0, 160) : 'FoodGuard', body: typeof push.body === 'string' ? push.body.slice(0, 500) : 'You have a new FoodGuard update.', data: { ...push, foodguardLocal: true, foodguardSound: sound }, sound: sound ? `notification_${tone}.wav` : false },
      trigger: { channelId: sound ? `foodguard-${tone}-v1` : 'foodguard-silent-v1' },
    });
    await saveEvent(ledger, push.eventId, sound ? 3 : 1);
  });
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(task, async ({ data, error }) => {
  if (!error && data && !('actionIdentifier' in data)) await presentNativePush(taskPushData(data));
});
if (Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient) {
  Notifications.setNotificationHandler({ handleNotification: async notification => {
    const data = notification.request.content.data;
    const local = data?.foodguardLocal === true;
    if (!local) void presentNativePush(taskPushData({ data })).catch(() => {});
    return { shouldShowBanner: local, shouldShowList: local, shouldPlaySound: local && data?.foodguardSound === true, shouldSetBadge: false };
  } });
  void Notifications.registerTaskAsync(task).catch(() => {});
}
