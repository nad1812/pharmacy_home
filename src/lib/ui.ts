import { Platform, Alert } from 'react-native';

// Кроссплатформенное подтверждение. На web системный Alert с кнопками не
// вызывает onPress (поэтому «Удалить» не срабатывало) — используем диалог
// браузера; на мобильном — обычный Alert с кнопками.
export function confirmAsync(message: string, title = 'Подтверждение'): Promise<boolean> {
  if (Platform.OS === 'web') {
    try {
      const g: any = globalThis as any;
      return Promise.resolve(typeof g.confirm === 'function' ? Boolean(g.confirm(message)) : true);
    } catch {
      return Promise.resolve(true);
    }
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Отмена', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Удалить', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

// Кроссплатформенное уведомление (на web обычный Alert показывает только заголовок).
export function notify(title: string, message?: string): void {
  if (Platform.OS === 'web') {
    try {
      const g: any = globalThis as any;
      if (typeof g.alert === 'function') g.alert(message ? `${title}\n${message}` : title);
    } catch {
      // ignore
    }
    return;
  }
  Alert.alert(title, message);
}
