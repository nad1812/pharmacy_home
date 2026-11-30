// Расчёт «Надо докупить» и «Надо проверить» из ПРАВИЛ (на средстве) и
// ФАКТОВ (на упаковке). Чистые функции — без сети и без React, чтобы легко
// проверять. Основа — реальные события, а не ручное «мало/нет».
import type { Medicine, PackageRow, StockState } from '../types';

export type BuyReason = 'low' | 'need_stock' | 'prescribed';
export type CheckReason = 'expiry' | 'after_open' | 'usage';

export type BuyItem = {
  medicineId: string;
  name: string;
  dosage: string | null;
  reason: BuyReason;
  count: number;          // сколько докупить (для need_stock), иначе 1
  stockState: StockState; // худшее состояние среди упаковок (для подписи)
};

export type CheckItem = {
  key: string;
  medicineId: string | null;
  packageId: string;
  name: string;
  dosage: string | null;
  reason: CheckReason;
  dueDate: string | null;  // дата, к которой привязана проверка (срок / вскрытие+жизнь / след. сверка)
  overdue: boolean;        // срок уже наступил/прошёл
};

export type Audit = { toBuy: BuyItem[]; toCheck: CheckItem[] };

export function buyReasonLabel(r: BuyReason): string {
  return r === 'need_stock' ? 'нет запаса' : r === 'prescribed' ? 'по назначению' : 'заканчивается';
}
export function checkReasonLabel(r: CheckReason): string {
  return r === 'expiry' ? 'срок годности' : r === 'after_open' ? 'после вскрытия' : 'сверить остаток';
}

function parseDate(s?: string | null): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}
function toISO(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(d: Date, days: number): Date { const x = new Date(d); x.setDate(x.getDate() + days); return x; }
function subMonths(d: Date, months: number): Date { const x = new Date(d); x.setMonth(x.getMonth() - months); return x; }

const num = (v: unknown, def: number): number => (typeof v === 'number' && !isNaN(v) ? v : def);
const bool = (v: unknown, def: boolean): boolean => (typeof v === 'boolean' ? v : def);

const WORST: StockState[] = ['new', 'plenty', 'normal', 'low', 'empty'];
const worstRank = (s: StockState) => WORST.indexOf(s);

export function computeAudit(medicines: Medicine[], packages: PackageRow[], todayISO: string): Audit {
  const today = parseDate(todayISO) ?? new Date();
  const t0 = today.getTime();
  const medById = new Map<string, Medicine>();
  for (const m of medicines) medById.set(m.id, m);

  const medOf = (p: PackageRow): Medicine | null =>
    (p.medicine_id ? medById.get(p.medicine_id) : null) ?? p.medicine ?? null;

  // --- Надо докупить (по средству) ---
  const byMed = new Map<string, PackageRow[]>();
  for (const p of packages) {
    const k = p.medicine_id || '';
    if (!k) continue;
    if (!byMed.has(k)) byMed.set(k, []);
    byMed.get(k)!.push(p);
  }

  const toBuy: BuyItem[] = [];
  byMed.forEach((pkgs, medId) => {
    const med = medById.get(medId) ?? pkgs[0]?.medicine ?? null;
    const name = med?.name ?? 'Без названия';
    const dosage = med?.dosage ?? null;
    const maintained = pkgs.filter((p) => p.kind === 'maintained');
    if (maintained.length === 0) return;

    // Режим «с запасом»: target = 1 в ходу + (target-1) закрытых запасных.
    if (bool(med?.keep_stock, false)) {
      const target = Math.max(1, num(med?.stock_target, 2));
      const nonEmpty = maintained.filter((p) => p.stock_state !== 'empty');
      const closed = nonEmpty.filter((p) => !p.opened_at).length;   // закрытая (не вскрытая) — это запас
      const inUse = nonEmpty.filter((p) => !!p.opened_at).length;   // вскрытая — в ходу, запасом не считается
      const requiredClosed = Math.max(0, target - 1);
      const buy = Math.max(0, requiredClosed - closed) + (inUse === 0 ? 1 : 0);
      if (buy > 0) {
        const worst = maintained.reduce((a, b) => (worstRank(b.stock_state) > worstRank(a.stock_state) ? b : a), maintained[0]);
        toBuy.push({ medicineId: medId, name, dosage, reason: 'need_stock', count: buy, stockState: worst.stock_state });
        return;
      }
    }

    // Переходный сигнал: ручное «мало/нет» — только если НЕТ свежей упаковки
    // (после покупки появляется «Новое» → сигнал гаснет).
    const good = maintained.some((p) => p.stock_state === 'new' || p.stock_state === 'plenty' || p.stock_state === 'normal');
    if (!good) {
      const worst = maintained.reduce((a, b) => (worstRank(b.stock_state) > worstRank(a.stock_state) ? b : a), maintained[0]);
      toBuy.push({ medicineId: medId, name, dosage, reason: 'low', count: 1, stockState: worst.stock_state });
    }
  });

  // Назначенные к покупке: остаток-упаковка пустая и привязана к назначению,
  // и по средству нет ни одной непустой упаковки (купили → статус ставят вручную → сигнал гаснет).
  byMed.forEach((pkgs, medId) => {
    if (toBuy.some((b) => b.medicineId === medId)) return;
    if (pkgs.some((p) => p.stock_state !== 'empty')) return;
    const need = pkgs.some((p) => p.kind === 'leftover' && p.stock_state === 'empty' && !!p.origin_prescription_id);
    if (!need) return;
    const med = medById.get(medId) ?? pkgs[0]?.medicine ?? null;
    toBuy.push({ medicineId: medId, name: med?.name ?? 'Без названия', dosage: med?.dosage ?? null, reason: 'prescribed', count: 1, stockState: 'empty' });
  });

  // --- Надо проверить (по упаковке — факты живут на упаковке) ---
  const toCheck: CheckItem[] = [];
  for (const p of packages) {
    if (p.stock_state === 'empty') continue; // пустую проверять нечего
    if (p.kind === 'leftover') continue;     // остатки не проверяем (v3)
    const med = medOf(p);
    const name = med?.name ?? 'Без названия';
    const dosage = med?.dosage ?? null;

    const cand: { reason: CheckReason; due: Date | null; prio: number }[] = [];

    // после вскрытия (заменить/выбросить) — высший приоритет
    if (bool(med?.check_after_open, false)) {
      const life = num(med?.open_life_days, 0);
      const opened = parseDate(p.opened_at);
      if (life > 0 && opened) {
        const due = addDays(opened, life);
        if (t0 >= due.getTime()) cand.push({ reason: 'after_open', due, prio: 3 });
      }
    }
    // срок годности — предупреждаем за expiry_warn_months
    if (bool(med?.check_expiry, true)) {
      const exp = parseDate(p.expiry_date);
      if (exp) {
        const warn = subMonths(exp, num(med?.expiry_warn_months, 6));
        if (t0 >= warn.getTime()) cand.push({ reason: 'expiry', due: exp, prio: 2 });
      }
    }
    // сверить остаток «по пользованию» — только постоянный запас
    if (bool(med?.check_usage, false) && p.kind === 'maintained') {
      const interval = num(med?.usage_check_days, 60);
      const lastChecked = parseDate(p.last_checked_at);
      const next = parseDate(p.next_check_at) ?? (lastChecked ? addDays(lastChecked, interval) : null);
      if (!next || t0 >= next.getTime()) cand.push({ reason: 'usage', due: next, prio: 1 });
    }

    if (cand.length === 0) continue;
    cand.sort((a, b) => b.prio - a.prio);
    const top = cand[0];
    toCheck.push({
      key: `${p.id}:${top.reason}`,
      medicineId: p.medicine_id ?? null,
      packageId: p.id,
      name, dosage,
      reason: top.reason,
      dueDate: top.due ? toISO(top.due) : null,
      overdue: top.due ? t0 >= top.due.getTime() : true,
    });
  }

  // Сортировки: докупка — сначала «нет запаса», потом по имени; проверки — по дате (раньше/просрочено вверх).
  const buyPrio = (r: BuyReason) => (r === 'need_stock' ? 0 : r === 'low' ? 1 : 2);
  toBuy.sort((a, b) => (buyPrio(a.reason) - buyPrio(b.reason)) || a.name.localeCompare(b.name));
  toCheck.sort((a, b) => (a.dueDate ?? '0000-00-00').localeCompare(b.dueDate ?? '0000-00-00'));

  return { toBuy, toCheck };
}
