import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import type { Person } from '../types';
import { listFamilyMembers, addPerson } from '../lib/db';
import { supabase } from '../lib/supabase';
import { s, colors } from '../theme';

export default function FamilyTab({ me }: { me: Person }) {
  const [members, setMembers] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [type, setType] = useState<'adult' | 'child'>('child');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMembers(await listFamilyMembers(me.family_id));
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id]);

  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    if (!name.trim()) {
      Alert.alert('Укажи имя');
      return;
    }
    setBusy(true);
    try {
      await addPerson(me.family_id, name.trim(), type);
      setName('');
      setType('child');
      await load();
    } catch (e: any) {
      Alert.alert('Ошибка', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.pad}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={s.h1}>Семья</Text>
        <Pressable style={s.btnGhost} onPress={() => supabase.auth.signOut()}>
          <Text>Выйти</Text>
        </Pressable>
      </View>

      {members.map((p) => (
        <View key={p.id} style={s.card}>
          <Text style={s.h2}>
            {p.name}
            {p.id === me.id ? ' (я)' : ''}
          </Text>
          <Text style={s.muted}>
            {p.type === 'adult' ? 'взрослый' : 'ребёнок'}
            {p.account_role ? ` · ${p.account_role}` : ''}
          </Text>
        </View>
      ))}

      <Text style={[s.h2, { marginTop: 12, marginBottom: 8 }]}>Добавить человека</Text>
      <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Имя (например, Оля)" />
      <View style={[s.row, { marginBottom: 8 }]}>
        {(['adult', 'child'] as const).map((t) => (
          <Pressable key={t} onPress={() => setType(t)} style={[s.chip, type === t && s.chipActive]}>
            <Text style={{ color: type === t ? '#fff' : colors.text }}>{t === 'adult' ? 'взрослый' : 'ребёнок'}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={s.btn} onPress={add} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Добавить</Text>}
      </Pressable>
    </ScrollView>
  );
}
