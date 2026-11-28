export type PublicStatus = "morning_available" | "afternoon_available" | "reserved" | "maintenance";
export type PublicRoom = { id: string; name: string; image: string; description: string };
export type PublicAvailability = {
  schemaVersion: 2;
  sourceVersion: number;
  updatedAt: string;
  rangeStart: string;
  rangeEnd: string;
  rooms: PublicRoom[];
  availability: Record<string, Record<string, PublicStatus>>;
};

export type PublicHolidays = { schemaVersion: 1; revision: string; updatedAt: string; years: number[]; holidays: Record<string,string> };

function validDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

/** 静的公開側でも内部項目の混入や未整備年を見逃さないよう検証します。 */
export function validatePublicHolidays(value: unknown): PublicHolidays {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("祝日JSONの形式が不正です");
  const p = value as PublicHolidays;
  if (Object.keys(p).sort().join(",") !== "holidays,revision,schemaVersion,updatedAt,years" || p.schemaVersion !== 1
    || typeof p.revision !== "string" || !/^[a-f0-9]{64}$/.test(p.revision)
    || typeof p.updatedAt !== "string" || !Number.isFinite(Date.parse(p.updatedAt)) || Date.parse(p.updatedAt) > Date.now()+300000
    || !p.holidays || typeof p.holidays !== "object" || Array.isArray(p.holidays)) throw new Error("祝日JSONの項目が不正です");
  const entries = Object.entries(p.holidays);
  if (entries.length < 1 || entries.length > 10000) throw new Error("祝日JSONの件数が不正です");
  for (const [day,name] of entries) {
    if (!validDateKey(day) || Number(day.slice(0,4)) < 1900 || typeof name !== "string" || !name.trim()
      || new TextEncoder().encode(name).length > 200 || /[\x00-\x1f\x7f]/.test(name)) throw new Error("祝日の日付・名称が不正です");
  }
  const years = [...new Set(entries.map(([day]) => Number(day.slice(0,4))))].sort((a,b)=>a-b);
  if (!Array.isArray(p.years) || p.years.some(y=>!Number.isInteger(y)) || JSON.stringify(p.years) !== JSON.stringify(years)) throw new Error("祝日JSONの収録年が不正です");
  return p;
}

export function missingHolidayYears(holidays: PublicHolidays, start: string, end: string): number[] {
  const missing = [];
  for (let year=Number(start.slice(0,4)); year<=Number(end.slice(0,4)); year++) if (!holidays.years.includes(year)) missing.push(year);
  return missing;
}

export function monthFullyBooked(dates: Date[], availability: Record<string,PublicStatus>, holidays: Record<string,string>): boolean {
  const business = dates.filter(d => d.getDay() !== 0 && d.getDay() !== 6 && !holidays[`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`]);
  return business.length > 0 && business.every(d => ["reserved","maintenance"].includes(availability[`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`]));
}

export function japanToday(now = Date.now()): Date {
  const shifted = new Date(now + 9 * 60 * 60 * 1000);
  return new Date(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 12);
}

export function validatePublicAvailability(value: unknown): PublicAvailability {
  if (!value || typeof value !== "object") throw new Error("公開データの形式が不正です");
  const payload = value as PublicAvailability;
  const keys = ["schemaVersion", "sourceVersion", "updatedAt", "rangeStart", "rangeEnd", "rooms", "availability"];
  if (Object.keys(payload).length !== keys.length || keys.some(key => !(key in payload)) || payload.schemaVersion !== 2 || !Number.isInteger(payload.sourceVersion) || payload.sourceVersion < 1) throw new Error("公開データの項目が不正です");
  if (typeof payload.updatedAt !== "string" || !Number.isFinite(Date.parse(payload.updatedAt)) || Date.parse(payload.updatedAt) > Date.now() + 300000) throw new Error("公開データの更新日時が不正です");
  const dateValid = validDateKey;
  if (!dateValid(payload.rangeStart) || !dateValid(payload.rangeEnd) || payload.rangeStart > payload.rangeEnd || (Date.parse(payload.rangeEnd) - Date.parse(payload.rangeStart)) / 86400000 > 92) throw new Error("公開データの表示期間が不正です");
  if (!Array.isArray(payload.rooms) || payload.rooms.length < 1 || payload.rooms.length > 32 || !payload.availability || typeof payload.availability !== "object" || Array.isArray(payload.availability)) throw new Error("試験室の構成が不正です");
  const ids = new Set<string>();
  const states: string[] = ["morning_available", "afternoon_available", "reserved", "maintenance"];
  for (const room of payload.rooms) {
    if (!room || Object.keys(room).sort().join(",") !== "description,id,image,name" || typeof room.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(room.id) || ids.has(room.id) || typeof room.name !== "string" || !room.name.trim() || typeof room.description !== "string" || typeof room.image !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.png$/.test(room.image)) throw new Error("試験室情報が不正です");
    ids.add(room.id);
    const days = payload.availability[room.id];
    if (!days || typeof days !== "object" || (Array.isArray(days) && days.length !== 0)) throw new Error("空き状況が不正です");
    for (const [day, state] of Object.entries(days)) {
      if (!dateValid(day) || day < payload.rangeStart || day > payload.rangeEnd || !states.includes(state)) throw new Error("空き状況の日付・状態が不正です");
    }
  }
  if (Object.keys(payload.availability).length !== ids.size || Object.keys(payload.availability).some(id => !ids.has(id))) throw new Error("試験室の構成が不正です");
  return payload;
}
