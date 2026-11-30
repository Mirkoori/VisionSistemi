// Lettura di un calendario iCal (Google Calendar) e rilevamento degli accavallamenti.
// Funzioni pure: la libreria ical.js viene passata dal chiamante (così si prova anche con Node).
// deno-lint-ignore-file no-explicit-any

export type CalEvent = { uid: string; title: string; start: string; end: string; allDay: boolean; location: string; };

const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);
const dayStr = (t: any) => `${String(t.year).padStart(4, "0")}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;

export function parseIcs(ICAL: any, text: string, from: Date, to: Date, maxEvents = 500): CalEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    try { if (!ICAL.TimezoneService.has(tz.getFirstPropertyValue("tzid"))) ICAL.TimezoneService.register(tz); } catch { /* ignora */ }
  }
  const masters = new Map<string, any>(); const exceptions: any[] = [];
  const out: CalEvent[] = [];
  for (const ve of root.getAllSubcomponents("vevent")) {
    if (String(ve.getFirstPropertyValue("status") || "").toUpperCase() === "CANCELLED") continue;
    if (String(ve.getFirstPropertyValue("transp") || "").toUpperCase() === "TRANSPARENT") continue; // "libero": non occupa
    if (ve.hasProperty("recurrence-id")) exceptions.push(ve); else masters.set(String(ve.getFirstPropertyValue("uid")), ve);
  }
  const push = (uid: string, title: unknown, s: any, e: any, loc: unknown, n: number) => {
    const allDay = !!s.isDate;
    let start: string, end: string;
    if (allDay) { start = dayStr(s); const ee = e ? e.clone() : s.clone(); if (!e) ee.day += 1; ee.day -= 1; ee.normalize?.(); end = dayStr(ee) < start ? start : dayStr(ee); }
    else { start = s.toJSDate().toISOString(); end = (e || s).toJSDate().toISOString(); }
    out.push({ uid: n ? `${uid}#${start}` : uid, title: clip(title || "(senza titolo)", 120), start, end, allDay, location: clip(loc, 160) });
  };
  const inWindow = (s: any, e: any) => {
    const a = s.isDate ? new Date(dayStr(s) + "T00:00:00Z") : s.toJSDate();
    const b = e ? (e.isDate ? new Date(dayStr(e) + "T00:00:00Z") : e.toJSDate()) : a;
    return b >= from && a <= to;
  };
  for (const [uid, ve] of masters) {
    if (out.length >= maxEvents) break;
    const ev = new ICAL.Event(ve);
    for (const ex of exceptions) if (String(ex.getFirstPropertyValue("uid")) === uid) { try { ev.relateException(ex); } catch { /* ignora */ } }
    if (!ev.isRecurring()) {
      if (inWindow(ev.startDate, ev.endDate)) push(uid, ev.summary, ev.startDate, ev.endDate, ev.location, 0);
      continue;
    }
    const it = ev.iterator(); let next: any, guard = 0;
    while ((next = it.next()) && guard++ < 2000 && out.length < maxEvents) {
      const jsStart = next.isDate ? new Date(dayStr(next) + "T00:00:00Z") : next.toJSDate();
      if (jsStart > to) break;
      const d = ev.getOccurrenceDetails(next);
      if (inWindow(d.startDate, d.endDate)) push(uid, d.item.summary, d.startDate, d.endDate, d.item.location, 1);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

// coppie di impegni con orario che si sovrappongono (gli impegni "tutto il giorno" non contano)
export function overlaps(list: CalEvent[]): Record<string, string[]> {
  const timed = list.filter((e) => !e.allDay);
  const res: Record<string, string[]> = {};
  for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length; j++) {
    const a = timed[i], b = timed[j];
    if (b.start >= a.end) continue; // ordinati per inizio: i successivi iniziano ancora più tardi
    if (a.start < b.end && b.start < a.end) { (res[a.uid] ||= []).push(b.uid); (res[b.uid] ||= []).push(a.uid); }
  }
  return res;
}
