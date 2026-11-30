import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import type { Person, Scheme, Symptom, SymptomState, SchemeBranch, SchemeRedflag } from '../types';
import { slotsLabel } from '../types';
import { listSymptoms, listSymptomStates } from '../lib/db';
import { loadSchemeContent, type BranchWithActions } from '../lib/schemes';
import { s, colors } from '../theme';
import { notify } from '../lib/ui';

const shadow = {
  shadowColor: '#1f3c30',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
};

export default function SchemeSummaryScreen({
  me, scheme, personName, onClose, onTreat,
}: {
  me: Person;
  scheme: Scheme;
  personName?: string;
  onClose: () => void;
  onTreat?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [symById, setSymById] = useState<Map<string, Symptom>>(new Map());
  const [stateById, setStateById] = useState<Map<string, SymptomState>>(new Map());
  const [symptomIds, setSymptomIds] = useState<string[]>([]);
  const [branches, setBranches] = useState<BranchWithActions[]>([]);
  const [redflags, setRedflags] = useState<SchemeRedflag[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [syms, states, content] = await Promise.all([
        listSymptoms(me.family_id),
        listSymptomStates(me.family_id),
        loadSchemeContent(scheme.id),
      ]);
      setSymById(new Map(syms.map((x) => [x.id, x] as const)));
      setStateById(new Map(states.map((x) => [x.id, x] as const)));
      setSymptomIds(content.symptomIds);
      setBranches(content.branches);
      setRedflags(content.redflags);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id, scheme.id]);

  useEffect(() => { load(); }, [load]);

  function symName(id: string | null): string {
    return (id && symById.get(id)?.name) || '';
  }
  function stateName(id: string | null): string {
    return (id && stateById.get(id)?.name) || '';
  }
  function branchCondition(b: SchemeBranch): string {
    const sym = symName(b.symptom_id);
    if (b.value_op && b.value_num != null) return `${sym} ${b.value_op} ${b.value_num}`.trim();
    const st = stateName(b.state_id);
    if (st) return `${sym} — ${st}`;
    if (sym) return `${sym} — любое состояние`;
    return b.title || 'ветка';
  }
  function redflagCondition(r: SchemeRedflag): string {
    const sym = symName(r.symptom_id);
    if (r.rule_kind === 'threshold' && r.value_op && r.value_num != null) return `${sym} ${r.value_op} ${r.value_num}`.trim();
    if (r.rule_kind === 'state') { const st = stateName(r.state_id); return st ? `${sym} — ${st}` : sym; }
    if (r.rule_kind === 'duration' && r.days != null) return `${sym} дольше ${r.days} дн.`.trim();
    return sym;
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text, flex: 1, paddingRight: 8 }}>{scheme.name}</Text>
        <Pressable onPress={onClose} style={{ padding: 6 }}>
          <Text style={{ color: colors.muted }}>закрыть</Text>
        </Pressable>
      </View>
      {personName ? <Text style={[s.muted, { marginBottom: 6 }]}>для: {personName}</Text> : null}
      <Text style={[s.muted, { marginBottom: 6 }]}>Что обычно делаем. Это не диагноз и не назначение врача.</Text>

      {err ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{err}</Text> : null}
      {loading ? <ActivityIndicator /> : null}

      {symptomIds.length > 0 ? (
        <View style={[s.row, { marginTop: 6, marginBottom: 4 }]}>
          {symptomIds.map((id) => (
            <View key={id} style={[s.chip, { backgroundColor: colors.tint, borderColor: '#cfe0d7' }]}>
              <Text style={{ color: colors.text, fontSize: 13 }}>{symName(id) || '—'}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {!loading && branches.length === 0 && redflags.length === 0 ? (
        <Text style={[s.muted, { marginTop: 8 }]}>Схема пустая — ни веток, ни условий пока нет.</Text>
      ) : null}

      {branches.map((b) => (
        <View key={b.id} style={[s.card, shadow]}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 2 }}>{branchCondition(b)}</Text>
          {b.title && (b.symptom_id || b.state_id || (b.value_op && b.value_num != null)) ? (
            <Text style={[s.muted, { marginBottom: 2 }]}>{b.title}</Text>
          ) : null}
          {b.actions.length === 0 ? (
            <Text style={s.muted}>шагов нет</Text>
          ) : (
            b.actions.map((a, idx) => {
              const parts: string[] = [];
              if (a.text) parts.push(a.text);
              if (a.medicine?.name) parts.push(a.medicine.name);
              const main = parts.join(' · ') || '—';
              const sl = slotsLabel(a.slots);
              return (
                <View key={a.id} style={{ flexDirection: 'row', paddingVertical: 5, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: '#f1f5f3' }}>
                  <Text style={{ color: colors.muted, width: 22 }}>{idx + 1}.</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontSize: 14 }}>{main}</Text>
                    {a.detail || sl ? (
                      <Text style={[s.muted, { fontSize: 12, marginTop: 1 }]}>
                        {[a.detail || '', sl].filter(Boolean).join('  ·  ')}
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
      ))}

      {redflags.length > 0 ? (
        <>
          <Text style={{ fontSize: 17, fontWeight: '700', color: colors.warn, marginTop: 14, marginBottom: 6 }}>Когда к врачу</Text>
          <View style={{ backgroundColor: '#fbf0e0', borderColor: '#f0dcbc', borderWidth: 1, borderRadius: 14, padding: 14 }}>
            {redflags.map((r, idx) => (
              <View key={r.id} style={{ paddingVertical: 6, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: '#f0dcbc' }}>
                <Text style={{ color: colors.warn, fontWeight: '700' }}>{redflagCondition(r)}</Text>
                {r.text ? <Text style={{ color: '#7a4a18', marginTop: 1 }}>{r.text}</Text> : null}
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Pressable
        style={[s.btn, { marginTop: 18 }]}
        onPress={() => (onTreat ? onTreat() : notify('Скоро', 'Лечение по схеме (эпизод с чек-ином) — на следующем шаге.'))}
      >
        <Text style={s.btnText}>Лечить по этой схеме</Text>
      </Pressable>
      <View style={{ height: 24 }} />
    </ScrollView>
  );
}
