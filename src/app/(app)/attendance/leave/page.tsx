import { today } from '@/lib/day';
import { done, optional, text, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Empty, Field, Flash } from '@/lib/ui';

// The database decides who may do each of these.
async function applyLeave(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.rpc('apply_leave', {
    first_day: text(form, 'first_day'), last_day: text(form, 'last_day'), why: text(form, 'why'),
  });
  done('/attendance/leave', error);
}

async function recommendLeave(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.rpc('recommend_leave', {
    request: Number(text(form, 'request')), yes: text(form, 'answer') === 'yes', note: optional(form, 'note'),
  });
  done('/attendance/leave', error);
}

async function decideLeave(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.rpc('decide_leave', {
    request: Number(text(form, 'request')), approve: text(form, 'answer') === 'yes', note: optional(form, 'note'),
  });
  done('/attendance/leave', error);
}

async function cancelLeave(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.rpc('cancel_leave', { request: Number(text(form, 'request')) });
  done('/attendance/leave', error);
}

async function saveAllowance(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { data, error } = await db.from('leave_settings')
    .update({ days_per_year: Number(text(form, 'days')) }).eq('one_row', true).select('days_per_year');
  done('/attendance/leave', error ?? (data?.length ? null : { message: t.notAllowed }));
}

type Leave = {
  id: number; profile_id: string; full_name: string; from_date: string; to_date: string; days: number;
  reason: string; status: keyof typeof t.leaveStatuses; recommended: boolean | null;
  recommended_by_name: string | null; recommend_note: string | null;
  decided_by_name: string | null; decision_note: string | null;
};

export default async function LeavePage({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  const owner = me.role === 'owner';
  const [{ data: list }, { data: balance }, { data: settings }] = await Promise.all([
    db.rpc('leave_list'),
    db.rpc('my_leave_balance'),
    db.from('leave_settings').select('days_per_year').single(),
  ]);
  const mine = balance?.[0] as { allowed: number; approved: number; pending: number } | undefined;
  const now = today();
  const weekAgo = new Date(Date.parse(now) - 7 * 86400000).toISOString().slice(0, 10);

  return (
    <>
      <h1>{t.leave}</h1>
      <Flash {...await searchParams} />

      {me.role === 'staff' && mine && (
        <>
          <div className="card ink">
            <div className="muted">{t.leaveLeft}</div>
            <strong className="big">{mine.allowed - mine.approved - mine.pending} {t.days}</strong>
            <div className="muted">
              {t.perYear}: {mine.allowed} · {t.leaveStatuses.approved}: {mine.approved} · {t.leaveStatuses.pending}: {mine.pending}
            </div>
          </div>
          <form action={applyLeave} className="card">
            <strong>{t.applyLeave}</strong>
            <Field label={t.firstDay} name="first_day" type="date" min={weekAgo} required />
            <Field label={t.lastDay} name="last_day" type="date" min={weekAgo} required />
            <Field label={t.reason} name="why" required />
            <button>{t.apply}</button>
          </form>
        </>
      )}

      {owner && (
        <form action={saveAllowance} className="card">
          <Field label={t.daysPerYear} name="days" type="number" min={0} max={366}
            defaultValue={settings?.days_per_year} required />
          <button>{t.save}</button>
        </form>
      )}

      <h2>{t.leaveRequests}</h2>
      {!list?.length && <Empty icon="clock" title={t.noLeave} hint={t.emptyLeave} />}
      {(list as Leave[] | null)?.map((l) => {
        const own = l.profile_id === me.id;
        const pending = l.status === 'pending';
        // The owner rejects a waiting request and cancels an approved one.
        const canCancel = owner
          ? l.status === 'approved'
          : own && (pending || (l.status === 'approved' && l.from_date > now));
        return (
          <div className="card" key={l.id}>
            <div className="row">
              <strong>{l.full_name}</strong>
              <span><span className={`tag ${l.status === 'approved' ? 'good' : l.status === 'pending' ? 'warn-tag' : l.status === 'rejected' ? 'bad' : ''}`}>{t.leaveStatuses[l.status]}</span></span>
            </div>
            <div>{day(l.from_date)} – {day(l.to_date)} · {l.days} {t.days}</div>
            <div>{l.reason}</div>
            {l.recommended !== null && (
              <div className="muted">
                {l.recommended ? t.recommendedBy : t.notRecommendedBy} {l.recommended_by_name}
                {l.recommend_note && `: ${l.recommend_note}`}
              </div>
            )}
            {l.decided_by_name && (
              <div className="muted">
                {t.leaveStatuses[l.status]}: {l.decided_by_name}
                {l.decision_note && ` · ${l.decision_note}`}
              </div>
            )}
            {pending && owner && (
              <form action={decideLeave}>
                <input type="hidden" name="request" value={l.id} />
                <Field label={t.leaveNote} name="note" />
                <button name="answer" value="yes">{t.approve}</button>{' '}
                <button name="answer" value="no" className="plain">{t.reject}</button>
              </form>
            )}
            {pending && me.role === 'branch_manager' && !own && (
              <form action={recommendLeave}>
                <input type="hidden" name="request" value={l.id} />
                <Field label={t.note} name="note" />
                <button name="answer" value="yes">{t.recommend}</button>{' '}
                <button name="answer" value="no" className="plain">{t.dontRecommend}</button>
              </form>
            )}
            {canCancel && (
              <form action={cancelLeave}>
                <input type="hidden" name="request" value={l.id} />
                <button className="plain">{t.cancelLeave}</button>
              </form>
            )}
          </div>
        );
      })}
    </>
  );
}
