import { useState } from 'react';
import {
  View, Text, TextInput, Pressable, Alert, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { resetPassword } from '../lib/db';
import { s, colors } from '../theme';

export default function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!email || !password) {
      Alert.alert('Заполни email и пароль');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) {
          Alert.alert(
            'Почти готово',
            'Проверь почту для подтверждения — или отключи Confirm email в Supabase → Authentication для быстрой разработки.',
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!email) {
      Alert.alert('Введи email', 'На него пришлём ссылку для сброса пароля.');
      return;
    }
    setBusy(true);
    try {
      await resetPassword(email.trim());
      Alert.alert('Письмо отправлено', 'Проверь почту. (Отправка работает, если в Supabase настроена почта — SMTP.)');
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[s.screen, { justifyContent: 'center' }]}
    >
      <View style={s.pad}>
        <Text style={s.h1}>Домашняя аптечка</Text>
        <Text style={[s.muted, { marginBottom: 16 }]}>{mode === 'signin' ? 'Вход' : 'Регистрация'}</Text>

        <TextInput
          style={s.input}
          placeholder="email"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />

        <View>
          <TextInput
            style={[s.input, { paddingRight: 78 }]}
            placeholder="пароль"
            secureTextEntry={!showPw}
            autoCapitalize="none"
            value={password}
            onChangeText={setPassword}
          />
          <Pressable onPress={() => setShowPw((v) => !v)} style={{ position: 'absolute', right: 12, top: 11, padding: 2 }}>
            <Text style={{ color: colors.primary }}>{showPw ? 'Скрыть' : 'Показать'}</Text>
          </Pressable>
        </View>

        <Pressable style={s.btn} onPress={submit} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{mode === 'signin' ? 'Войти' : 'Зарегистрироваться'}</Text>}
        </Pressable>

        {mode === 'signin' ? (
          <Pressable onPress={forgot} disabled={busy} style={{ marginTop: 12, alignItems: 'center' }}>
            <Text style={{ color: colors.primary }}>Забыли пароль?</Text>
          </Pressable>
        ) : null}

        <Pressable onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')} style={{ marginTop: 14, alignItems: 'center' }}>
          <Text style={{ color: colors.primary }}>
            {mode === 'signin' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
