import { requireOptionalNativeModule } from 'expo';
type Speech = { initialize(): Promise<boolean>; speak(text: string): Promise<boolean>; stop(): Promise<void> };
const speech = () => requireOptionalNativeModule<Speech>('FoodGuardSpeech');
let generation = 0;
export const stopNavigationVoice = () => { generation++; return speech()?.stop().catch(() => {}); };
export async function speakNavigation(text: string) {
  const module = speech();
  const expected = generation;
  if (!module) return false;
  try {
    let ready = await module.initialize();
    for (let attempt = 0; !ready && attempt < 8 && expected === generation; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 150));
      ready = await module.initialize();
    }
    if (!ready || expected !== generation) return false;
    return await module.speak(text);
  } catch { return false; }
}
