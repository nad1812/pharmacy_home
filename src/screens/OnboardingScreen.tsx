import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, Alert, ActivityIndicator } from 'react-native';
import { createFamily, hasAnyFamily } from '../lib/db';
import { supabase } from '../lib/supabase';
import { s, colors } from '../theme';

export default function OnboardingScreen({ onDone }: { onDone: () => void }) {
  const [checking, setChecking] = useState(true);
  const [exists, setExists] = useState(false);
  const [family, setFamily] = useState('Наша семья');
  const [owner, setOwner] = useState('Надежда');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    hasAnyFamily()
      .then(setExists)
      .catch(() => setExists(false))
      .finally(() => setChecking(false));
  }, []);

  async function create() {
    setBusy(true);
    try {
      await createFamily(family.trim() || 'Наша семья', owner.trim() || 'Я');
      onDone();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <View style={[s.screen, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator />
      </View>
    );
  }

  // Семья уже создана — второй раз не создаём. Пользователь ждёт приглашения.
  if (exists) {
    return (
      <View style={[s.screen, s.pad, { justifyContent: 'center' }]}>
        <Text style={s.h1}>Тебя ещё не добавили</Text>
        <Text style={[s.muted, { marginBottom: 16, lineHeight: 20 }]}>
          Семья уже создана. Чтобы попасть в неё, попроси владельца добавить тебя
          (пока это делается вручную; приглашения по почте появятся позже).
        </Text>
        <Pressable style={s.btnGhost} onPress={() => supabase.auth.signOut()}>
          <Text>Выйти</Text>
        </Pressable>
      </View>
    );
  }

  // Первый запуск — семьи ещё нет.
  return (
    <View style={[s.screen, s.pad, { justifyContent: 'center' }]}>
      <Text style={s.h1}>Создать семью</Text>
      <Text style={[s.muted, { marginBottom: 16 }]}>Первый раз: заведём семью и тебя как владельца (полный доступ).</Text>
      <Text style={s.muted}>Название семьи</Text>
      <TextInput style={s.input} value={family} onChangeText={setFamily} />
      <Text style={s.muted}>Твоё имя</Text>
      <TextInput style={s.input} value={owner} onChangeText={setOwner} />
      <Pressable style={s.btn} onPress={create} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Создать семью</Text>}
      </Pressable>
    </View>
  );
}
