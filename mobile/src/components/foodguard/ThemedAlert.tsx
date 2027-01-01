import { useEffect, useState, type PropsWithChildren } from 'react';
import { Modal, type AlertButton, type AlertOptions } from 'react-native';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { Text, View } from './ThemedNative';
import { Action } from './Button';

type Notice = { title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions };
const notices: Notice[] = [];
let notify: (() => void) | undefined;
/** Keep native permission dialogs native; present application notices in FoodGuard. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    notices.push({ title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options });
    notify?.();
  },
};

export function ThemedAlertProvider({ children }: PropsWithChildren) {
  const { dark } = useFoodguardAppearance();
  const [, update] = useState(0);
  useEffect(() => {
    const changed = () => update(value => value + 1);
    notify = changed; changed();
    return () => { if (notify === changed) notify = undefined; };
  }, []);
  const notice = notices[0];
  const dismiss = (button?: AlertButton) => {
    if (notices[0] !== notice) return;
    notices.shift(); update(value => value + 1);
    if (button) button.onPress?.(); else notice?.options?.onDismiss?.();
  };
  return <>{children}{notice && <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => {
    if (notice.options?.cancelable === false) return;
    const cancel = notice.buttons.find(button => button.style === 'cancel');
    dismiss(cancel);
  }}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.65)' }}><View accessibilityViewIsModal style={{ width: '100%', maxWidth: 400, alignSelf: 'center', padding: 22, gap: 16, borderRadius: 20, backgroundColor: dark ? darkTheme.card : lightTheme.card }}><Text accessibilityRole="header" style={{ fontFamily: fonts.semibold, fontSize: 18, color: dark ? darkTheme.text : lightTheme.text }}>{notice.title}</Text>{!!notice.message && <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: dark ? darkTheme.secondary : lightTheme.secondary }}>{notice.message}</Text>}{notice.buttons.map((button, index) => <Action key={index} title={button.text ?? 'OK'} destructive={button.style === 'destructive'} primary={button.style !== 'cancel' && button.style !== 'destructive'} onPress={() => dismiss(button)} />)}</View></View></Modal>}</>;
}
