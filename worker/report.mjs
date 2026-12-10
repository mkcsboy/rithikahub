// The owners' daily WhatsApp report. The job runs at 10:30 pm India time and sends if every
// active branch has closed the day. If not, the 11 pm run sends it anyway, naming the open shops.
// Messages go through CallMeBot (free); each owner saves their own key on their profile.

const rupees = (paise) => {
  const digits = paise % 100 === 0 ? 0 : 2;
  return '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

// Today in India, and whether it is 11 pm or later (the last run).
function indiaNow(now) {
  const india = new Date(now.getTime() + 330 * 60000);
  return { day: india.toISOString().slice(0, 10), late: india.getUTCHours() >= 23 };
}

export function reportText(report) {
  const date = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(report.day));
  const open = report.branches.filter((b) => !b.closed).map((b) => b.name);
  const sum = (key) => report.branches.reduce((total, b) => total + Number(b[key]), 0);
  const revenue = sum('revenue');
  const lines = [
    `*RithikaHub daily report*`, date,
    open.length ? `Not closed yet: ${open.join(', ')}` : `All ${report.branches.length} shops closed.`,
  ];
  for (const b of report.branches) {
    const gap = b.closed ? Number(b.counted) - Number(b.expected) : 0;
    const cash = !b.closed ? 'Not closed'
      : `Counted ${rupees(Number(b.counted))}` + (gap === 0 ? ', matched'
        : `, ${rupees(Math.abs(gap))} ${gap < 0 ? 'short' : 'over'}${b.verified ? ', verified' : ', not verified'}`);
    lines.push('', `*${b.name}*`,
      `Revenue ${rupees(Number(b.revenue))} · Collected ${rupees(Number(b.collected))}`,
      `GPay/QR ${rupees(Number(b.qr))} · Shop expenses ${rupees(Number(b.expense))}`,
      `Cash: ${cash}`,
      `Tickets: ${b.new_tickets} new, ${b.delivered} delivered`);
  }
  lines.push('', '*Total*',
    `Revenue ${rupees(revenue)}`,
    `Owner expenses ${rupees(Number(report.owner_expenses))}`,
    `Net ${rupees(revenue - Number(report.owner_expenses))}`,
    `Shop expenses ${rupees(sum('expense'))}`,
    `Money due from customers ${rupees(Number(report.due))} (${report.dues} tickets)`,
    `Overdue files: ${report.overdue}`);
  return lines.join('\n');
}

export async function sendWhatsApp(phone, apiKey, text) {
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}`
    + `&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url);
  return response.ok;
}

export async function sendDailyReport(db, now = new Date()) {
  const { day, late } = indiaNow(now);
  const call = async (name, args) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  };
  const { data: sent } = await db.from('daily_reports').select('day').eq('day', day).maybeSingle();
  if (sent) return 'already sent';

  const report = await call('daily_report', { day });
  if (!report.branches.length) return 'no branches';
  if (!late && report.branches.some((b) => !b.closed)) return 'waiting for closings';

  const people = await call('report_recipients');
  if (!people.length) return 'no owner has saved a WhatsApp key';
  const text = reportText(report);
  let delivered = 0;
  for (const person of people) {
    if (await sendWhatsApp(person.phone, person.api_key, text).catch(() => false)) delivered += 1;
  }
  if (delivered) await db.from('daily_reports').insert({ day, sent_to: delivered });
  return `sent to ${delivered} of ${people.length}`;
}
