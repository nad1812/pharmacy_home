import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, RefreshControl, Modal } from 'react-native';
import type {
  Person, Symptom, Medicine, MedicineCategory, PackageRow,
  TreatmentContent, TreatmentProcedure, TreatmentStep, TreatmentIntake, TreatmentSource, Slot,
} from '../types';
import { SOURCE_OPTIONS, sourceLabel, SLOT_OPTIONS, slotsLabel } from '../types';
import {
  listMedicines, listCategories, listPackages, loadTreatment,
  addProcedure, deleteProcedure, addStep, updateStep, deleteStep, addIntake, deleteIntake,
  seedNoseTreatment,
} from '../lib/db';
import { s, colors } from '../theme';
import { confirmAsync, notify } from '../lib/ui';

const shadow = {
  shadowColor: '#1f3c30', shadowOpacity: 0.06, shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 }, elevation: 2,
};
const qLabel = { fontSize: 11, color: colors.muted, marginTop: 9, marginBottom: 2 };
const qText = { fontSize: 14, color: colors.text, lineHeight: 20 };

type SubjectMode = 'medicine' | 'category' | 'text';

type StepDraft = {
  role: string; mode: SubjectMode;
  medicineId: string | null; categoryId: string | null; freeText: string;
  instruction: string; condition: string; courseLimit: string; source: TreatmentSource;
};
function emptyStep(): StepDraft {
  return { role: '', mode: 'medicine', medicineId: null, categoryId: null, freeText: '', instruction: '', condition: '', courseLimit: '', source: 'home' };
}

type ProcDraft = { name: string; schedule: string; goal: string; check: string; source: TreatmentSource };
function emptyProc(): ProcDraft { return { name: '', schedule: '', goal: '', check: '', source: 'home' }; }

type IntakeDraft = {
  mode: SubjectMode; medicineId: string | null; categoryId: string | null; freeText: string;
  dose: string; schedule: string; slots: Slot[]; method: string; courseLimit: string; source: TreatmentSource;
};
function emptyIntake(): IntakeDraft {
  return { mode: 'medicine', medicineId: null, categoryId: null, freeText: '', dose: '', schedule: '', slots: [], method: '', courseLimit: '', source: 'home' };
}

function subjectFields(mode: SubjectMode, medicineId: string | null, categoryId: string | null, freeText: string) {
  if (mode === 'medicine') return { ok: !!medicineId, medicine_id: medicineId, category_id: null, free_text: null };
  if (mode === 'category') return { ok: !!categoryId, medicine_id: null, category_id: categoryId, free_text: null };
  const t = freeText.trim();
  return { ok: !!t, medicine_id: null, category_id: null, free_text: t || null };
}

function stepLabel(st: TreatmentStep): string {
  if (st.medicine) return st.medicine.name;
  if (st.category) return `${st.category.name} (любой из категории)`;
  return st.free_text ?? '—';
}
function intakeLabel(it: TreatmentIntake): string {
  if (it.medicine) return it.medicine.name;
  if (it.category) return `${it.category.name} (любой из категории)`;
  return it.free_text ?? '—';
}
function intakeWhen(it: TreatmentIntake): string {
  const parts: string[] = [];
  if (it.schedule_text) parts.push(it.schedule_text);
  const sl = slotsLabel(it.slots);
  if (sl) parts.push(sl);
  return parts.join(' · ');
}

export default function SymptomTreatmentScreen({
  me, symptom, onClose, onOpenFullCard,
}: {
  me: Person; symptom: Symptom; onClose: () => void; onOpenFullCard: (medicineId: string) => void;
}) {
  const [meds, setMeds] = useState<Medicine[]>([]);
  const [cats, setCats] = useState<MedicineCategory[]>([]);
  const [packs, setPacks] = useState<PackageRow[]>([]);
  const [quickMed, setQuickMed] = useState<Medicine | null>(null);
  const [content, setContent] = useState<TreatmentContent>({ procedures: [], intakes: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [procOpen, setProcOpen] = useState(false);
  const [pd, setPd] = useState<ProcDraft>(emptyProc());
  const [stepFor, setStepFor] = useState<string | null>(null);
  const [sd, setSd] = useState<StepDraft>(emptyStep());
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [idft, setIdft] = useState<IntakeDraft>(emptyIntake());
  const [medFilter, setMedFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, c, pk, cont] = await Promise.all([
        listMedicines(me.family_id),
        listCategories(me.family_id),
        listPackages(me.family_id).catch(() => [] as PackageRow[]),
        loadTreatment(me.family_id, symptom.id),
      ]);
      setMeds(m); setCats(c); setPacks(pk); setContent(cont);
    } catch (e: any) {
      notify('Ошибка', e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [me.family_id, symptom.id]);

  useEffect(() => { load(); }, [load]);

  function resetDrafts() {
    setProcOpen(false); setPd(emptyProc());
    setStepFor(null); setSd(emptyStep());
    setIntakeOpen(false); setIdft(emptyIntake());
    setMedFilter('');
  }
  function nextOrder(nums: number[]): number { return nums.length ? Math.max(...nums) + 1 : 0; }
  function openQuick(medId: string) { setQuickMed(meds.find((m) => m.id === medId) ?? null); }
  function stockLine(medId: string): string {
    const mine = packs.filter((p) => p.medicine_id === medId && p.stock_state !== 'empty');
    if (!mine.length) return 'в аптечке: нет';
    const opened = mine.filter((p) => p.opened_at).length;
    const closed = mine.length - opened;
    const parts: string[] = [];
    if (closed) parts.push(`${closed} закр.`);
    if (opened) parts.push(`${opened} вскрыт`);
    return 'в аптечке: ' + parts.join(' · ');
  }

  const isNose = symptom.name.trim().toLowerCase().includes('нос') && !symptom.name.toLowerCase().includes('насмор');

  async function seedNose() {
    const ok = await confirmAsync(
      'Заполнить лечение носа по нашему образцу (2 процедуры и 4 отдельных приёма)? Лекарства подберу из аптечки по названию.',
      'Завести нос по образцу?',
    );
    if (!ok) return;
    setBusy(true);
    try {
      const r = await seedNoseTreatment(me.family_id);
      await load();
      if (r.skipped) notify('Уже есть', 'У «Нос» уже заведено лечение — образец не добавлял.');
      else {
        const tail = r.text ? ` ${r.text} вписаны текстом (нет в аптечке).` : '';
        notify('Готово', `Нос заведён: 2 процедуры, ${r.steps} шагов, ${r.intakes} приёма. Связано: ${r.linked}.${tail}`);
      }
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
    finally { setBusy(false); }
  }

  async function saveProc() {
    if (!pd.name.trim()) { notify('Укажи название процедуры'); return; }
    setBusy(true);
    try {
      await addProcedure(me.family_id, symptom.id, {
        name: pd.name.trim(),
        schedule_text: pd.schedule.trim() || null,
        goal: pd.goal.trim() || null,
        check_text: pd.check.trim() || null,
        source: pd.source,
        sort_order: nextOrder(content.procedures.map((p) => p.sort_order)),
      });
      resetDrafts(); await load();
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
    finally { setBusy(false); }
  }
  async function askDeleteProc(p: TreatmentProcedure) {
    const ok = await confirmAsync(`Удалить процедуру «${p.name}» со всеми шагами?`, 'Удалить процедуру?');
    if (!ok) return;
    try { await deleteProcedure(p.id); await load(); } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function saveStep() {
    if (!stepFor) return;
    const subj = subjectFields(sd.mode, sd.medicineId, sd.categoryId, sd.freeText);
    if (!subj.ok) { notify('Укажи средство, категорию или текст шага'); return; }
    const proc = content.procedures.find((p) => p.id === stepFor);
    setBusy(true);
    try {
      await addStep(me.family_id, stepFor, {
        position: nextOrder((proc?.steps ?? []).map((x) => x.position)),
        role: sd.role.trim() || null,
        medicine_id: subj.medicine_id, category_id: subj.category_id, free_text: subj.free_text,
        instruction: sd.instruction.trim() || null, condition: sd.condition.trim() || null,
        course_limit: sd.courseLimit.trim() || null, source: sd.source,
      });
      resetDrafts(); await load();
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
    finally { setBusy(false); }
  }
  async function askDeleteStep(st: TreatmentStep) {
    const ok = await confirmAsync('Удалить этот шаг?', 'Удалить шаг?');
    if (!ok) return;
    try { await deleteStep(st.id); await load(); } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function moveStep(proc: TreatmentProcedure, idx: number, dir: -1 | 1) {
    const steps = proc.steps ?? [];
    const j = idx + dir;
    if (j < 0 || j >= steps.length) return;
    const a = steps[idx]; const b = steps[j];
    try {
      await updateStep(a.id, { position: b.position });
      await updateStep(b.id, { position: a.position });
      await load();
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }
  async function saveIntake() {
    const subj = subjectFields(idft.mode, idft.medicineId, idft.categoryId, idft.freeText);
    if (!subj.ok) { notify('Укажи средство, категорию или текст приёма'); return; }
    setBusy(true);
    try {
      await addIntake(me.family_id, symptom.id, {
        medicine_id: subj.medicine_id, category_id: subj.category_id, free_text: subj.free_text,
        dose: idft.dose.trim() || null, schedule_text: idft.schedule.trim() || null,
        slots: idft.slots.length ? idft.slots.join(',') : null,
        method: idft.method.trim() || null, course_limit: idft.courseLimit.trim() || null,
        source: idft.source, sort_order: nextOrder(content.intakes.map((x) => x.sort_order)),
      });
      resetDrafts(); await load();
    } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
    finally { setBusy(false); }
  }
  async function askDeleteIntake(it: TreatmentIntake) {
    const ok = await confirmAsync(`Удалить приём «${intakeLabel(it)}»?`, 'Удалить приём?');
    if (!ok) return;
    try { await deleteIntake(it.id); await load(); } catch (e: any) { notify('Ошибка', e?.message ?? String(e)); }
  }

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <Pressable onPress={onClose} style={{ marginBottom: 8 }}><Text style={{ color: colors.muted }}>‹ Симптомы</Text></Pressable>
      <Text style={{ fontSize: 23, fontWeight: '700', color: colors.text }}>{symptom.name}</Text>
      <Text style={[s.muted, { marginBottom: 14 }]}>
        Лечение симптома: процедуры (по шагам) и отдельные приёмы. Наш опыт и назначения — ориентир, сверяй с врачом.
      </Text>

      {isNose && content.procedures.length === 0 && content.intakes.length === 0 && !loading ? (
        <Pressable style={[s.btnGhost, { marginBottom: 14 }]} onPress={seedNose} disabled={busy}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>✨ Завести нос по образцу</Text>
        </Pressable>
      ) : null}

      {loading ? <ActivityIndicator style={{ marginVertical: 10 }} /> : null}

      {/* Процедуры */}
      <Text style={[s.h2, { marginBottom: 8 }]}>Процедуры</Text>
      {content.procedures.length === 0 && !loading ? <Text style={[s.muted, { marginBottom: 8 }]}>Процедур пока нет.</Text> : null}

      {content.procedures.map((proc) => (
        <View key={proc.id} style={[s.card, shadow]}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 2 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{proc.name}</Text>
              {proc.schedule_text ? <Text style={{ color: colors.primaryDark, fontWeight: '600', marginTop: 1 }}>{proc.schedule_text}</Text> : null}
            </View>
            <Pressable onPress={() => askDeleteProc(proc)} style={{ paddingHorizontal: 6, paddingVertical: 2 }}><Text style={{ color: colors.danger, fontSize: 18 }}>✕</Text></Pressable>
          </View>
          <View style={{ marginBottom: 6 }}><SourceBadge source={proc.source} /></View>
          {proc.goal ? <Text style={[s.muted, { marginBottom: 4 }]}>Задача: {proc.goal}</Text> : null}

          {(proc.steps ?? []).map((st, idx) => (
            <View key={st.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#f0f4f2' }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <Text style={{ width: 22, color: colors.muted, fontWeight: '700' }}>{idx + 1}.</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 14 }}>
                    {st.role ? <Text style={{ color: colors.primaryDark }}>{st.role}: </Text> : null}
                    <SubjectText medicineId={st.medicine_id} label={stepLabel(st)} onOpenMedicine={openQuick} />
                  </Text>
                  {st.instruction ? <Text style={[s.muted, { fontSize: 13, marginTop: 1 }]}>{st.instruction}</Text> : null}
                  {st.condition ? <Text style={{ fontSize: 12, color: colors.warn, marginTop: 1 }}>условие: {st.condition}</Text> : null}
                  {st.course_limit ? <Text style={{ fontSize: 12, color: colors.warn, marginTop: 1 }}>курс: {st.course_limit}</Text> : null}
                  {st.source && st.source !== 'home' ? <View style={{ marginTop: 3 }}><SourceBadge source={st.source} /></View> : null}
                </View>
                <View style={{ alignItems: 'center', marginRight: 2 }}>
                  <Pressable onPress={() => moveStep(proc, idx, -1)} style={{ paddingHorizontal: 4, paddingVertical: 1 }}><Text style={{ color: idx === 0 ? '#cdd8d2' : colors.muted }}>▲</Text></Pressable>
                  <Pressable onPress={() => moveStep(proc, idx, 1)} style={{ paddingHorizontal: 4, paddingVertical: 1 }}><Text style={{ color: idx === (proc.steps ?? []).length - 1 ? '#cdd8d2' : colors.muted }}>▼</Text></Pressable>
                </View>
                <Pressable onPress={() => askDeleteStep(st)} style={{ paddingHorizontal: 4, paddingTop: 2 }}><Text style={{ color: colors.danger }}>✕</Text></Pressable>
              </View>
            </View>
          ))}

          {proc.check_text ? <Text style={{ marginTop: 6, color: colors.primaryDark, fontSize: 13 }}>Проверка: {proc.check_text}</Text> : null}

          {stepFor === proc.id ? (
            <View style={{ marginTop: 10, backgroundColor: '#fbfdfc', borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 11 }}>
              <Text style={[s.muted, { marginBottom: 4 }]}>Роль (необязательно)</Text>
              <TextInput style={s.input} value={sd.role} onChangeText={(t) => setSd({ ...sd, role: t })} placeholder="промыть · закапать · подождать" />
              <Text style={[s.muted, { marginBottom: 4 }]}>Что в шаге</Text>
              <Subject mode={sd.mode} setMode={(m) => setSd({ ...sd, mode: m })} meds={meds} cats={cats}
                medicineId={sd.medicineId} setMedicineId={(id) => setSd({ ...sd, medicineId: id })}
                categoryId={sd.categoryId} setCategoryId={(id) => setSd({ ...sd, categoryId: id })}
                freeText={sd.freeText} setFreeText={(t) => setSd({ ...sd, freeText: t })}
                filter={medFilter} setFilter={setMedFilter} />
              <Text style={[s.muted, { marginBottom: 4, marginTop: 8 }]}>Инструкция</Text>
              <TextInput style={s.input} value={sd.instruction} onChangeText={(t) => setSd({ ...sd, instruction: t })} placeholder="способ, ожидание" />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Text style={[s.muted, { marginBottom: 4 }]}>Условие</Text><TextInput style={s.input} value={sd.condition} onChangeText={(t) => setSd({ ...sd, condition: t })} placeholder="если нужно" /></View>
                <View style={{ flex: 1 }}><Text style={[s.muted, { marginBottom: 4 }]}>Лимит курса</Text><TextInput style={s.input} value={sd.courseLimit} onChangeText={(t) => setSd({ ...sd, courseLimit: t })} placeholder="≤7 дней" /></View>
              </View>
              <Text style={[s.muted, { marginBottom: 4 }]}>Источник</Text>
              <SourceChips value={sd.source} onChange={(v) => setSd({ ...sd, source: v })} />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Pressable style={[s.btn, { flex: 1 }]} onPress={saveStep} disabled={busy}><Text style={s.btnText}>Добавить шаг</Text></Pressable>
                <Pressable style={[s.btnGhost, { paddingHorizontal: 16 }]} onPress={resetDrafts}><Text style={{ color: colors.text }}>Отмена</Text></Pressable>
              </View>
            </View>
          ) : (
            <Pressable style={[s.chip, { borderStyle: 'dashed', alignSelf: 'flex-start', marginTop: 8 }]} onPress={() => { resetDrafts(); setStepFor(proc.id); }}>
              <Text style={{ color: colors.primary }}>＋ шаг</Text>
            </Pressable>
          )}
        </View>
      ))}

      {procOpen ? (
        <View style={[s.card, shadow]}>
          <Text style={[s.h2, { marginBottom: 8 }]}>Новая процедура</Text>
          <Text style={[s.muted, { marginBottom: 4 }]}>Название</Text>
          <TextInput style={s.input} value={pd.name} onChangeText={(t) => setPd({ ...pd, name: t })} placeholder="Промывка · Лечение · Ингаляция" />
          <Text style={[s.muted, { marginBottom: 4 }]}>Как часто</Text>
          <TextInput style={s.input} value={pd.schedule} onChangeText={(t) => setPd({ ...pd, schedule: t })} placeholder="5–6 раз в день" />
          <Text style={[s.muted, { marginBottom: 4 }]}>Задача (необязательно)</Text>
          <TextInput style={s.input} value={pd.goal} onChangeText={(t) => setPd({ ...pd, goal: t })} placeholder="убрать заложенность" />
          <Text style={[s.muted, { marginBottom: 4 }]}>Проверка в конце (необязательно)</Text>
          <TextInput style={s.input} value={pd.check} onChangeText={(t) => setPd({ ...pd, check: t })} placeholder="нос дышит" />
          <Text style={[s.muted, { marginBottom: 4 }]}>Источник</Text>
          <SourceChips value={pd.source} onChange={(v) => setPd({ ...pd, source: v })} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <Pressable style={[s.btn, { flex: 1 }]} onPress={saveProc} disabled={busy}><Text style={s.btnText}>Добавить процедуру</Text></Pressable>
            <Pressable style={[s.btnGhost, { paddingHorizontal: 16 }]} onPress={resetDrafts}><Text style={{ color: colors.text }}>Отмена</Text></Pressable>
          </View>
        </View>
      ) : (
        <Pressable style={[s.btnGhost, { marginBottom: 16 }]} onPress={() => { resetDrafts(); setProcOpen(true); }}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>＋ Добавить процедуру</Text>
        </Pressable>
      )}

      {/* Отдельные приёмы */}
      <Text style={[s.h2, { marginTop: 8, marginBottom: 8 }]}>Отдельные приёмы</Text>
      <Text style={[s.muted, { marginBottom: 8, fontSize: 12 }]}>Вне процедуры, своё расписание (Зиртек утром, Назонекс на ночь).</Text>
      {content.intakes.length === 0 && !loading ? <Text style={[s.muted, { marginBottom: 8 }]}>Отдельных приёмов пока нет.</Text> : null}

      {content.intakes.map((it) => (
        <View key={it.id} style={[s.card, shadow]}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                <SubjectText medicineId={it.medicine_id} label={intakeLabel(it)} onOpenMedicine={openQuick} />
              </Text>
              {intakeWhen(it) ? <Text style={{ color: colors.primaryDark, marginTop: 1 }}>{intakeWhen(it)}</Text> : null}
              {it.dose ? <Text style={[s.muted, { marginTop: 1 }]}>доза: {it.dose}</Text> : null}
              {it.method ? <Text style={[s.muted, { marginTop: 1 }]}>{it.method}</Text> : null}
              {it.course_limit ? <Text style={{ fontSize: 12, color: colors.warn, marginTop: 1 }}>курс: {it.course_limit}</Text> : null}
              <View style={{ marginTop: 4 }}><SourceBadge source={it.source} /></View>
            </View>
            <Pressable onPress={() => askDeleteIntake(it)} style={{ paddingHorizontal: 6, paddingVertical: 2 }}><Text style={{ color: colors.danger, fontSize: 18 }}>✕</Text></Pressable>
          </View>
        </View>
      ))}

      {intakeOpen ? (
        <View style={[s.card, shadow]}>
          <Text style={[s.h2, { marginBottom: 8 }]}>Новый приём</Text>
          <Text style={[s.muted, { marginBottom: 4 }]}>Что принимаем</Text>
          <Subject mode={idft.mode} setMode={(m) => setIdft({ ...idft, mode: m })} meds={meds} cats={cats}
            medicineId={idft.medicineId} setMedicineId={(id) => setIdft({ ...idft, medicineId: id })}
            categoryId={idft.categoryId} setCategoryId={(id) => setIdft({ ...idft, categoryId: id })}
            freeText={idft.freeText} setFreeText={(t) => setIdft({ ...idft, freeText: t })}
            filter={medFilter} setFilter={setMedFilter} />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <View style={{ flex: 1 }}><Text style={[s.muted, { marginBottom: 4 }]}>Доза</Text><TextInput style={s.input} value={idft.dose} onChangeText={(t) => setIdft({ ...idft, dose: t })} placeholder="10 капель" /></View>
            <View style={{ flex: 1 }}><Text style={[s.muted, { marginBottom: 4 }]}>Как часто</Text><TextInput style={s.input} value={idft.schedule} onChangeText={(t) => setIdft({ ...idft, schedule: t })} placeholder="3 раза в день" /></View>
          </View>
          <Text style={[s.muted, { marginBottom: 4 }]}>Когда (можно несколько)</Text>
          <View style={[s.row, { marginBottom: 8 }]}>
            {SLOT_OPTIONS.map((o) => {
              const on = idft.slots.includes(o.key);
              return (
                <Pressable key={o.key} onPress={() => setIdft({ ...idft, slots: on ? idft.slots.filter((x) => x !== o.key) : [...idft.slots, o.key] })} style={[s.chip, on && s.chipActive]}>
                  <Text style={{ color: on ? '#fff' : colors.text, fontSize: 13 }}>{o.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Text style={[s.muted, { marginBottom: 4 }]}>Способ</Text><TextInput style={s.input} value={idft.method} onChangeText={(t) => setIdft({ ...idft, method: t })} placeholder="рассасывать" /></View>
            <View style={{ flex: 1 }}><Text style={[s.muted, { marginBottom: 4 }]}>Лимит курса</Text><TextInput style={s.input} value={idft.courseLimit} onChangeText={(t) => setIdft({ ...idft, courseLimit: t })} placeholder="10 дней" /></View>
          </View>
          <Text style={[s.muted, { marginBottom: 4 }]}>Источник</Text>
          <SourceChips value={idft.source} onChange={(v) => setIdft({ ...idft, source: v })} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <Pressable style={[s.btn, { flex: 1 }]} onPress={saveIntake} disabled={busy}><Text style={s.btnText}>Добавить приём</Text></Pressable>
            <Pressable style={[s.btnGhost, { paddingHorizontal: 16 }]} onPress={resetDrafts}><Text style={{ color: colors.text }}>Отмена</Text></Pressable>
          </View>
        </View>
      ) : (
        <Pressable style={[s.btnGhost, { marginBottom: 16 }]} onPress={() => { resetDrafts(); setIntakeOpen(true); }}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>＋ Добавить приём</Text>
        </Pressable>
      )}

      {/* Когда к врачу — следующим шагом */}
      <Text style={[s.h2, { marginTop: 8, marginBottom: 8 }]}>Когда к врачу</Text>
      <Text style={[s.muted, { marginBottom: 20, fontSize: 12 }]}>Поводы обратиться к врачу (и «двойной симптом») — добавлю здесь следующим шагом.</Text>

      <Modal visible={!!quickMed} transparent animationType="fade" onRequestClose={() => setQuickMed(null)}>
        <Pressable onPress={() => setQuickMed(null)} style={{ flex: 1, backgroundColor: 'rgba(20,30,26,0.35)', justifyContent: 'center', padding: 22 }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: '#fff', borderRadius: 18, padding: 16 }}>
            {quickMed ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                  <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: colors.text }}>{quickMed.name}</Text>
                  <Pressable onPress={() => setQuickMed(null)} style={{ padding: 4 }}><Text style={{ color: colors.muted, fontSize: 18 }}>✕</Text></Pressable>
                </View>
                <Text style={{ fontSize: 12, color: colors.primaryDark, fontWeight: '700', marginBottom: 6 }}>
                  {stockLine(quickMed.id)}{quickMed.pack_qty != null ? ` · в упаковке ${quickMed.pack_qty}${quickMed.pack_unit ? ' ' + quickMed.pack_unit : ''}` : ''}
                </Text>

                <Text style={qLabel}>Что это и зачем</Text>
                {quickMed.description
                  ? <Text style={qText}>{quickMed.description}</Text>
                  : <Text style={[qText, { color: colors.muted }]}>Пока не заполнено. Открой полную карточку, чтобы добавить «что это и зачем».</Text>}

                {quickMed.purpose ? (<><Text style={qLabel}>Для чего</Text><Text style={qText}>{quickMed.purpose}</Text></>) : null}
                {quickMed.usage_rules ? (<><Text style={qLabel}>Схема применения</Text><Text style={qText}>{quickMed.usage_rules}</Text></>) : null}
                {quickMed.notes ? (<><Text style={qLabel}>Мои заметки</Text><Text style={qText}>{quickMed.notes}</Text></>) : null}

                <Pressable style={[s.btn, { marginTop: 14 }]} onPress={() => { const id = quickMed.id; setQuickMed(null); onOpenFullCard(id); }}>
                  <Text style={s.btnText}>Открыть полную карточку</Text>
                </Pressable>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}

// ---------- Мелкие компоненты ----------

function SubjectText({ medicineId, label, onOpenMedicine }: { medicineId: string | null; label: string; onOpenMedicine: (id: string) => void }) {
  if (medicineId) {
    return <Text onPress={() => onOpenMedicine(medicineId)} style={{ fontWeight: '700', color: colors.primaryDark, textDecorationLine: 'underline' }}>{label}</Text>;
  }
  return <Text style={{ fontWeight: '600' }}>{label}</Text>;
}

function SourceBadge({ source }: { source: string }) {
  const doctor = source === 'doctor';
  const instr = source === 'instruction';
  const bg = doctor ? '#fdefe8' : instr ? '#eef1f6' : colors.tint;
  const fg = doctor ? colors.warn : instr ? '#4a5568' : colors.primaryDark;
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingVertical: 2, paddingHorizontal: 9, alignSelf: 'flex-start' }}>
      <Text style={{ fontSize: 11, color: fg }}>{sourceLabel(source)}</Text>
    </View>
  );
}

function SourceChips({ value, onChange }: { value: TreatmentSource; onChange: (v: TreatmentSource) => void }) {
  return (
    <View style={[s.row, { marginBottom: 2 }]}>
      {SOURCE_OPTIONS.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} style={[s.chip, value === o.key && s.chipActive]}>
          <Text style={{ color: value === o.key ? '#fff' : colors.text, fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Subject(props: {
  mode: SubjectMode; setMode: (m: SubjectMode) => void;
  meds: Medicine[]; cats: MedicineCategory[];
  medicineId: string | null; setMedicineId: (id: string | null) => void;
  categoryId: string | null; setCategoryId: (id: string | null) => void;
  freeText: string; setFreeText: (t: string) => void;
  filter: string; setFilter: (t: string) => void;
}) {
  const { mode, setMode, meds, cats, medicineId, categoryId, freeText, setMedicineId, setCategoryId, setFreeText, filter, setFilter } = props;
  const selMed = meds.find((m) => m.id === medicineId) ?? null;
  const list = meds.filter((m) => (filter.trim() ? m.name.toLowerCase().includes(filter.trim().toLowerCase()) : true)).slice(0, 20);
  const MODES: { key: SubjectMode; label: string }[] = [
    { key: 'medicine', label: 'Лекарство' }, { key: 'category', label: 'Категория' }, { key: 'text', label: 'Текст' },
  ];
  return (
    <View>
      <View style={s.row}>
        {MODES.map((m) => (
          <Pressable key={m.key} onPress={() => setMode(m.key)} style={[s.chip, mode === m.key && s.chipActive]}>
            <Text style={{ color: mode === m.key ? '#fff' : colors.text, fontSize: 13 }}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      {mode === 'medicine' ? (
        selMed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
            <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{selMed.name}</Text>
            <Pressable onPress={() => setMedicineId(null)}><Text style={{ color: colors.danger, fontSize: 13 }}>убрать</Text></Pressable>
          </View>
        ) : (
          <View>
            <TextInput style={[s.input, { marginTop: 6 }]} value={filter} onChangeText={setFilter} placeholder="поиск лекарства из аптечки" />
            {list.map((m) => (
              <Pressable key={m.id} onPress={() => { setMedicineId(m.id); setFilter(''); }} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eef4f1' }}>
                <Text style={{ color: colors.text }}>{m.name}</Text>
              </Pressable>
            ))}
            {list.length === 0 ? <Text style={[s.muted, { paddingVertical: 6 }]}>Не нашли — возможно, средства ещё нет в аптечке.</Text> : null}
          </View>
        )
      ) : mode === 'category' ? (
        <View style={[s.row, { marginTop: 6 }]}>
          {cats.map((c) => (
            <Pressable key={c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} style={[s.chip, categoryId === c.id && s.chipActive]}>
              <Text style={{ color: categoryId === c.id ? '#fff' : colors.text, fontSize: 13 }}>{c.name}</Text>
            </Pressable>
          ))}
          {cats.length === 0 ? <Text style={[s.muted, { marginTop: 6 }]}>Категорий пока нет.</Text> : null}
        </View>
      ) : (
        <TextInput style={[s.input, { marginTop: 6 }]} value={freeText} onChangeText={setFreeText} placeholder="например: высморкать · подождать 1–2 мин" />
      )}
    </View>
  );
}
