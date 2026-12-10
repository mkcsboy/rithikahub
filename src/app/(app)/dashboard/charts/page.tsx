import Link from '@/lib/link';
import { Icon } from '@/lib/icons';
import { rs, today } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Flash } from '@/lib/ui';

type Row = { day: string; branch_id: string | null; source: string | null; revenue: number; expense: number };

const total = (rows: Row[]) => rows.reduce(
  (sum, r) => ({ revenue: sum.revenue + r.revenue, expense: sum.expense + r.expense }),
  { revenue: 0, expense: 0 });

// A horizontal bar with its figure beside it, so nothing depends on colour or hovering.
function Bar({ value, max, out }: { value: number; max: number; out?: boolean }) {
  return (
    <div className={out ? 'bar out' : 'bar'}>
      <div><i style={{ width: `${(Math.max(value, 0) / max) * 100}%` }} /></div>
      <b>{rs(value)}</b>
    </div>
  );
}

type Query = { branch?: string; days?: string };

export default async function Charts({ searchParams }: { searchParams: Promise<Query> }) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') return <Flash error={t.notAllowed} />;
  const query = await searchParams;
  const days = query.days === '30' ? 30 : 7;
  const dates = Array.from({ length: days }, (_, back) =>
    new Date(Date.parse(today()) - back * 86400000).toISOString().slice(0, 10));
  const [{ data, error }, { data: branchRows }] = await Promise.all([
    db.rpc('report', { first_day: dates[days - 1], last_day: dates[0] }),
    db.from('branches').select('id, name').eq('is_active', true).order('name'),
  ]);
  const all = (data ?? []) as Row[];
  const branches = branchRows ?? [];
  const chosen = branches.find((b) => b.id === query.branch);
  // general expenses count only in "all branches"
  const rows = chosen ? all.filter((r) => r.branch_id === chosen.id) : all;

  const byDay = dates.map((date) => ({ date, ...total(rows.filter((r) => r.day === date)) }));
  const dayMax = Math.max(1, ...byDay.flatMap((d) => [d.revenue, d.expense]));

  const ranking = branches
    .map((b) => ({ ...b, ...total(all.filter((r) => r.branch_id === b.id)) }))
    .sort((a, b) => (b.revenue - b.expense) - (a.revenue - a.expense));
  const rankMax = Math.max(1, ...ranking.flatMap((b) => [b.revenue, b.expense]));

  const services = [...new Set(rows.filter((r) => r.revenue !== 0).map((r) => r.source!))]
    .map((source) => ({ source, revenue: total(rows.filter((r) => r.source === source)).revenue }))
    .sort((a, b) => b.revenue - a.revenue);
  const serviceMax = Math.max(1, ...services.map((s) => s.revenue));
  const kinds: Record<string, string> = t.kinds;

  const link = (branch: string | undefined, period: number) =>
    `/dashboard/charts?days=${period}${branch ? `&branch=${branch}` : ''}`;
  const sum = total(rows);

  return (
    <>
      <Link className="back-link" href="/dashboard"><Icon name="back" />{t.dashboard}</Link>
      <h1>{t.charts}</h1>
      <Flash error={error?.message} />
      <p className="chips">
        {[7, 30].map((n) => (
          <Link key={n} href={link(chosen?.id, n)} aria-current={n === days ? 'page' : undefined}>
            {t.lastDays(n)}
          </Link>
        ))}
      </p>
      <p className="chips">
        <Link href={link(undefined, days)} aria-current={chosen ? undefined : 'page'}>{t.allBranches}</Link>
        {branches.map((b) => (
          <Link key={b.id} href={link(b.id, days)} aria-current={b.id === chosen?.id ? 'page' : undefined}>
            {b.name}
          </Link>
        ))}
      </p>
      <p className="legend"><span /> {t.revenue} <span className="out" /> {t.ownerExpenses}</p>

      <h2>{t.overTime}</h2>
      <p className="muted">
        {t.revenue} {rs(sum.revenue)} · {t.expenses} {rs(sum.expense)} · {t.netShort} {rs(sum.revenue - sum.expense)}
      </p>
      <div className="card">
        {byDay.map((d) => (
          <div className="group" key={d.date}>
            <div className="muted">{day(d.date)}</div>
            <Bar value={d.revenue} max={dayMax} />
            <Bar value={d.expense} max={dayMax} out />
          </div>
        ))}
      </div>

      <h2>{t.branchRanking}</h2>
      <div className="card">
        {ranking.map((b, place) => (
          <div className="group" key={b.id}>
            <strong>{place + 1}. {b.name}</strong> <span className="muted">{t.netShort} {rs(b.revenue - b.expense)}</span>
            <Bar value={b.revenue} max={rankMax} />
            <Bar value={b.expense} max={rankMax} out />
          </div>
        ))}
      </div>

      <h2>{t.byService}</h2>
      {!services.length && <p>{t.none}</p>}
      {!!services.length && (
        <div className="card">
          {services.map((s) => (
            <div className="group" key={s.source}>
              <div>{kinds[s.source] ?? s.source}</div>
              <Bar value={s.revenue} max={serviceMax} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
