/**
 * KPTC Scheduler のメイン画面。
 * 予定表とユーザー・予定種別管理を一つの画面で制御します。
 */

import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SchedulerSync, type Mutation, type SyncStatus } from "./lib/scheduler-sync";
import { calendarMemberFilter, defaultScheduleMemberId } from "./lib/scheduler-filter";
import {
  groupWatcherApi,
  groups,
  type Holiday,
  type HolidayImportPreview,
  type JsonDownloadKind,
  type JsonDownloadInfo,
  type SchedulerHolidays,
  type AuditEntry,
  type AuthAccount,
  type AuthenticatedBootstrapResponse,
  type AvailabilityPublishStatus,
  type Member,
  type ScheduleCategory,
  type ScheduleItem,
  type ScheduleImportPreview,
  type SharedState,
  type SessionRole,
} from "./lib/group-watcher-api";

type Section = "schedule" | "members";
type CalendarView = "day" | "week" | "month";
type EditorState = { mode: "create"; memberId: string; date: string } | { mode: "edit"; item: ScheduleItem };
type ClipboardState = { mode: "copy" | "cut"; items: ScheduleItem[] };
type CellTarget = { memberId: string; date: string };
type ContextMenuState = { scheduleId: string; x: number; y: number };
type CellContextMenuState = { target: CellTarget; x: number; y: number };
type PendingMoveState = {
  scheduleId: string;
  title: string;
  target: CellTarget;
  targetEndDate: string;
  sourceMemberName: string;
  targetMemberName: string;
  sourceDateLabel: string;
  targetDateLabel: string;
};
type ManagementTab = "members" | "categories" | "audit";
type AdminModal = "enter" | "password" | null;

// 日付はタイムゾーン境界で前後しないよう、常に正午を基準に計算します。
const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

function dateAtNoon(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 12);
}

function dateKey(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function addDays(value: Date, amount: number) {
  const result = dateAtNoon(value);
  result.setDate(result.getDate() + amount);
  return result;
}

function addMonths(value: Date, amount: number) {
  const result = new Date(value.getFullYear(), value.getMonth() + amount, 1, 12);
  return result;
}

function daysBetween(from: string, to: string) {
  return Math.round((dateAtNoon(new Date(`${to}T12:00:00`)).getTime() - dateAtNoon(new Date(`${from}T12:00:00`)).getTime()) / 86400000);
}

function scheduleOccursOn(item: ScheduleItem, targetKey: string) {
  // 開始日から終了日までの範囲に、表示対象の日付が含まれるか判定します。
  const endDate = item.endDate || item.date;
  const duration = Math.max(0, daysBetween(item.date, endDate));
  const offset = daysBetween(item.date, targetKey);
  return offset >= 0 && offset <= duration;
}

function mondayOf(value: Date) {
  const result = dateAtNoon(value);
  const offset = result.getDay() === 0 ? -6 : 1 - result.getDay();
  result.setDate(result.getDate() + offset);
  return result;
}

function sameDate(a: Date, b: Date) {
  return dateKey(a) === dateKey(b);
}

function weekDates(value: Date) {
  const monday = mondayOf(value);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

const defaultPublicAvailabilityUrl = import.meta.env.VITE_KPTC_PUBLIC_AVAILABILITY_URL || "";

function openRoomAvailability(publicUrl: string) {
  try {
    if (!["http:","https:"].includes(new URL(publicUrl).protocol)) throw new Error();
  } catch { window.alert("公開カレンダーのURLが未設定または不正です。管理者へお問い合わせください。"); return; }
  // スケジューラーを保持したまま、公開用の空き状況を独立したタブで開きます。
  window.open(publicUrl, "_blank", "noopener,noreferrer");
}

function monthGridDates(value: Date) {
  const first = new Date(value.getFullYear(), value.getMonth(), 1, 12);
  const start = mondayOf(first);
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

function formatLongDate(value: Date) {
  return `${value.getFullYear()}年${value.getMonth() + 1}月${value.getDate()}日（${weekdayNames[value.getDay()]}）`;
}

function formatPeriod(value: Date, view: CalendarView) {
  if (view === "day") return formatLongDate(value);
  if (view === "month") return `${value.getFullYear()}年${value.getMonth() + 1}月`;
  const dates = weekDates(value);
  const start = dates[0];
  const end = dates[6];
  if (start.getFullYear() !== end.getFullYear()) {
    return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 — ${end.getFullYear()}年${end.getMonth() + 1}月${end.getDate()}日`;
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 — ${end.getMonth() + 1}月${end.getDate()}日`;
  }
  return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 — ${end.getDate()}日`;
}

function categoryStyle(name: string, categories: ScheduleCategory[]) {
  const color = categories.find((category) => category.name === name)?.color ?? "#718096";
  return { "--event-color": color, "--event-bg": `${color}18` } as React.CSSProperties;
}

function scheduleTimeLabel(item: ScheduleItem) {
  if (item.timePreset === "all-day") return "終日";
  if (item.timePreset === "morning") return "午前";
  if (item.timePreset === "afternoon") return "午後";
  return item.start;
}

function SectionIcon({ symbol }: { symbol: string }) {
  return <span className="nav-symbol" aria-hidden="true">{symbol}</span>;
}

function Avatar({ member, small = false }: { member: Member; small?: boolean }) {
  return (
    <span className={`avatar ${small ? "avatar-small" : ""}`} style={{ "--avatar-color": member.color } as React.CSSProperties} aria-hidden="true">
      {member.initials}
    </span>
  );
}

function Logo() {
  return (
    <div className="brand-lockup" aria-label="KPTC Scheduler">
      <span className="brand-mark"><span>K</span></span>
      <span className="brand-copy"><b>KPTC Scheduler</b><small>チームの今を、ひと目で。</small></span>
    </div>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="empty-state"><span aria-hidden="true">○</span><p>{children}</p></div>;
}

export default function Home() {
  // サーバーと共有する業務データと、画面内だけで使う選択状態を分けて保持します。
  const [section, setSection] = useState<Section>("schedule");
  const [view, setView] = useState<CalendarView>("week");
  const [calendarDate, setCalendarDate] = useState(() => dateAtNoon(new Date()));
  const [group, setGroup] = useState<string>("すべてのグループ");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [search, setSearch] = useState("");
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [categories, setCategories] = useState<ScheduleCategory[]>([]);
  const [scheduleEditor, setScheduleEditor] = useState<EditorState | null>(null);
  const [memberEditor, setMemberEditor] = useState<Member | "new" | null>(null);
  const [categoryEditor, setCategoryEditor] = useState<ScheduleCategory | "new" | null>(null);
  const [managementTab, setManagementTab] = useState<ManagementTab>("members");
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<string[]>([]);
  const [selectedCell, setSelectedCell] = useState<CellTarget | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [cellContextMenu, setCellContextMenu] = useState<CellContextMenuState | null>(null);
  const [pendingMove, setPendingMove] = useState<PendingMoveState | null>(null);
  const [toast, setToast] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [serverAvailable, setServerAvailable] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentRole, setCurrentRole] = useState<SessionRole>("user");
  const [adminModal, setAdminModal] = useState<AdminModal>(null);
  const [adminModePasswordConfigured, setAdminModePasswordConfigured] = useState(false);
  const [authAccounts, setAuthAccounts] = useState<AuthAccount[]>([]);
  const [publicAvailabilityUrl, setPublicAvailabilityUrl] = useState(defaultPublicAvailabilityUrl);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [availabilityPublish, setAvailabilityPublish] = useState<AvailabilityPublishStatus | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("saving");
  const [syncError, setSyncError] = useState("");
  const [commandPending, setCommandPending] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [holidayImportOpen, setHolidayImportOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [holidayData, setHolidayData] = useState<SchedulerHolidays | null>(null);
  const mutationRef = useRef<Mutation>({ action: "更新", summary: "共有データを更新" });
  const syncRef = useRef<SchedulerSync | null>(null);
  if (syncRef.current === null) {
    syncRef.current = new SchedulerSync({
      save: (delta, payload, mutation) => groupWatcherApi.saveDelta(delta, payload.version, payload.csrfToken, mutation.action, mutation.summary),
      bootstrap: () => groupWatcherApi.bootstrap(),
      onApply: applyServerPayload,
      onStatus: (status) => { setSyncStatus(status); if (status === "saved") setSyncError(""); },
      onSaved: (mutation) => setToast(mutation.successMessage || "変更を共有データに保存しました"),
      onError: (message) => { setSyncError(message); setToast(message); },
    });
  }
  const sync = syncRef.current;
  const pointerDragRef = useRef<{ scheduleId: string; startX: number; startY: number } | null>(null);

  function applySharedState(state: SharedState) {
    setMembers(state.members);
    setSchedules(state.schedules);
    setCategories(state.categories);
  }

  function applyServerPayload(payload: AuthenticatedBootstrapResponse, visible: SharedState) {
    setCurrentUserId(payload.currentUserId);
    setCurrentRole(payload.role);
    setAdminModePasswordConfigured(payload.adminModePasswordConfigured);
    setPublicAvailabilityUrl(payload.publicAvailabilityPageUrl || defaultPublicAvailabilityUrl);
    setAuthAccounts(payload.authAccounts);
    setHolidayData(payload.holidays);
    if (payload.role !== "admin") setSection("schedule");
    setAuditLogs(payload.audit);
    setAvailabilityPublish(payload.availabilityPublish);
    applySharedState(visible);
  }

  function markMutation(action: string, summary: string, successMessage?: string) {
    mutationRef.current = { action, summary, successMessage };
  }

  useEffect(() => {
    // 初期表示で共有DBと祝日を取得。失敗時は編集させず原因を表示します。
    let active = true;
    groupWatcherApi.bootstrap().then((payload) => {
      if (!active) return;
      sync.initialize(payload);
      setAuthReady(true);
    }).catch((reason) => {
      if (!active) return;
      setSyncError(reason instanceof Error ? reason.message : "");
      setServerAvailable(false);
      setSyncStatus("offline");
      setAuthReady(true);
    });
    return () => { active = false; sync.cancelTimer(); };
    // 初回だけ共有データとログイン状態を取得します。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    // 描画済みの最新編集を、通信の応答より先に同期担当へ渡します。
    if (authReady && serverAvailable && currentUserId) sync.update({ members, schedules, categories }, mutationRef.current);
  }, [authReady, categories, currentUserId, members, schedules, serverAvailable, sync]);

  useEffect(() => {
    const warnUnsaved = (event: BeforeUnloadEvent) => {
      if (sync.pending) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warnUnsaved);
    return () => window.removeEventListener("beforeunload", warnUnsaved);
  }, [sync]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const closeMenu = () => { setContextMenu(null); setCellContextMenu(null); };
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    return () => {
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
    };
  }, []);

  const memberFilter = useMemo(() => calendarMemberFilter(members, group, selectedMemberId, search), [group, members, selectedMemberId, search]);
  const filteredMembers = memberFilter.visible;
  const defaultTargetMemberId = defaultScheduleMemberId(members, memberFilter.activeMemberId, currentUserId);

  function clearCalendarSelection() {
    setSelectedScheduleIds([]);
    setSelectedCell(null);
    setContextMenu(null);
    setCellContextMenu(null);
    setPendingMove(null);
  }

  function changeDisplayedMember(memberId: string) {
    setSelectedMemberId(memberId);
    clearCalendarSelection();
  }

  function changeGroup(nextGroup: string) {
    setGroup(nextGroup);
    changeDisplayedMember("");
  }

  useEffect(() => {
    // 削除・所属変更された選択ユーザーを引きずらず、全員表示へ戻します。
    if (selectedMemberId && !memberFilter.activeMemberId) {
      setSelectedMemberId("");
      clearCalendarSelection();
    }
  }, [selectedMemberId, memberFilter.activeMemberId]);
  const canEditSchedule = serverAvailable && syncStatus !== "offline" && !commandPending && !importOpen && !holidayImportOpen && !downloadsOpen && (currentRole === "admin" || currentRole === "user");
  const canManageUsers = canEditSchedule && currentRole === "admin";
  const selectedSchedules = selectedScheduleIds.map((id) => schedules.find((item) => item.id === id)).filter((item): item is ScheduleItem => Boolean(item));
  const selectedSchedule = selectedSchedules.length === 1 ? selectedSchedules[0] : null;

  async function enterAdminMode(password: string) {
    if (!serverAvailable) throw new Error("内部サーバーへ接続できません");
    setCommandPending(true);
    try {
      await sync.command(payload => groupWatcherApi.enterAdminMode(password, payload.csrfToken));
      setAdminModal(null);
      setToast("管理者モードへ切り替えました");
    } finally { setCommandPending(false); }
  }

  async function inspectDownloads(): Promise<JsonDownloadInfo[]> {
    let files: JsonDownloadInfo[] = [];
    setCommandPending(true);
    try {
      await sync.command(async payload => {
        const response = await groupWatcherApi.downloadInfo(payload.csrfToken);
        files = response.files;
        return response;
      });
      return files;
    } finally { setCommandPending(false); }
  }

  async function downloadJson(kind: JsonDownloadKind): Promise<void> {
    setCommandPending(true);
    try {
      await sync.command(async payload => {
        const file = await groupWatcherApi.downloadJson(kind, payload.csrfToken);
        const url = URL.createObjectURL(file.blob);
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = file.filename;
        document.body.append(anchor); anchor.click(); anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return payload;
      });
    } finally { setCommandPending(false); }
  }

  async function exitAdminMode() {
    if (!serverAvailable) return;
    setCommandPending(true);
    try {
      await sync.command(payload => groupWatcherApi.exitAdminMode(payload.csrfToken));
      setAdminModal(null);
      setSection("schedule");
      setToast("一般モードへ戻りました");
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "一般モードへ戻せませんでした");
    } finally { setCommandPending(false); }
  }

  async function changeAdminPassword(currentPassword: string, newPassword: string) {
    setCommandPending(true);
    try {
      await sync.command(payload => groupWatcherApi.changeAdminPassword(currentPassword, newPassword, payload.csrfToken));
      setAdminModal(null);
      setToast("管理者パスワードを変更しました");
    } finally { setCommandPending(false); }
  }

  async function previewScheduleImport(file: File): Promise<ScheduleImportPreview> {
    setCommandPending(true);
    let preview!: ScheduleImportPreview;
    try {
      await sync.command(async payload => {
        const response = await groupWatcherApi.importSchedules(file, "preview", payload.version, payload.csrfToken);
        preview = { ...response.importResult, version: response.version };
        return response;
      });
      return preview;
    } finally { setCommandPending(false); }
  }

  async function applyScheduleImport(file: File, preview: ScheduleImportPreview) {
    setCommandPending(true);
    try {
      await sync.command(payload => groupWatcherApi.importSchedules(file, "apply", preview.version, payload.csrfToken));
      setImportOpen(false);
      setToast(`JSONから予定を${preview.added}件登録しました（登録済み${preview.skipped}件）`);
    } finally { setCommandPending(false); }
  }

  async function retrySync() {
    setCommandPending(true);
    try { await sync.retry(); }
    catch { /* 原因と未保存状態は同期担当が画面へ表示します。 */ }
    finally { setCommandPending(false); }
  }

  async function previewHolidayImport(file: File): Promise<HolidayImportPreview> {
    setCommandPending(true);
    let result!: HolidayImportPreview;
    try {
      await sync.command(async payload => {
        const response = await groupWatcherApi.importHolidays(file, "preview", "", payload.csrfToken);
        result = response.holidayImportResult;
        return response;
      });
      return result;
    } finally { setCommandPending(false); }
  }

  async function applyHolidayImport(file: File, preview: HolidayImportPreview) {
    setCommandPending(true);
    let added = 0;
    try {
      await sync.command(async payload => {
        const response = await groupWatcherApi.importHolidays(file, "apply", preview.revision, payload.csrfToken);
        added = response.holidayImportResult.added;
        return response;
      });
      setHolidayImportOpen(false);
      setToast(`祝日を${added}件追加しました。公開JSONの配信状態も確認してください`);
    } finally { setCommandPending(false); }
  }

  async function undoAudit(entry: AuditEntry) {
    if (!entry.canUndo || !serverAvailable) return;
    if (!window.confirm(`「${entry.summary}」を取り消しますか？`)) return;
    setCommandPending(true);
    try {
      await sync.command(payload => groupWatcherApi.undo(entry.id, payload.version, payload.csrfToken));
      setToast("操作を取り消して以前の状態に戻しました");
    } catch (error) { setToast(error instanceof Error ? error.message : "取り消せませんでした。最新状態を確認してください"); }
    finally { setCommandPending(false); }
  }

  function openCreateSchedule(target?: Partial<CellTarget>) {
    if (!canEditSchedule) { setToast("閲覧専用のため予定は登録できません"); return; }
    if (!members.length) {
      setToast("先にユーザーを登録してください");
      setSection("members");
      return;
    }
    setScheduleEditor({
      mode: "create",
      memberId: target?.memberId ?? defaultTargetMemberId,
      date: target?.date ?? dateKey(calendarDate),
    });
  }

  function saveSchedule(event: FormEvent<HTMLFormElement>) {
    // 時間帯プリセットを実時刻へ変換し、新規作成と編集を同じ形式で保存します。
    event.preventDefault();
    if (!canEditSchedule) return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    if (!title || !scheduleEditor) return;
    const startDate = String(form.get("date"));
    const endDate = String(form.get("endDate") || startDate);
    if (endDate < startDate) {
      setToast("終了日は開始日以降にしてください");
      return;
    }
    const timePreset = String(form.get("timePreset") ?? "custom") as NonNullable<ScheduleItem["timePreset"]>;
    const presetTimes = timePreset === "all-day" ? ["00:00", "23:59"] : timePreset === "morning" ? ["09:00", "12:00"] : timePreset === "afternoon" ? ["13:00", "17:00"] : [String(form.get("start")), String(form.get("end"))];
    if (startDate === endDate && presetTimes[1] <= presetTimes[0]) {
      setToast("終了時刻は開始時刻より後にしてください");
      return;
    }
    const nextItem: ScheduleItem = {
      id: scheduleEditor.mode === "edit" ? scheduleEditor.item.id : `s-${Date.now()}`,
      memberId: String(form.get("memberId")),
      date: startDate,
      endDate,
      start: presetTimes[0],
      end: presetTimes[1],
      timePreset,
      title,
      location: String(form.get("location") ?? "").trim(),
      category: String(form.get("category")),
      memo: String(form.get("memo") ?? ""),
      private: form.get("private") === "on",
    };
    markMutation(scheduleEditor.mode === "edit" ? "予定編集" : "予定作成", `${nextItem.title}（${nextItem.date}〜${nextItem.endDate}）`, scheduleEditor.mode === "edit" ? "予定を更新しました" : "予定を登録しました");
    setSchedules((items) => scheduleEditor.mode === "edit" ? items.map((item) => item.id === nextItem.id ? nextItem : item) : [...items, nextItem]);
    setSelectedScheduleIds([nextItem.id]);
    setSelectedCell({ memberId: nextItem.memberId, date: nextItem.date });
    setScheduleEditor(null);
  }

  function actionScheduleIds(anchorId?: string) {
    if (!anchorId) return selectedScheduleIds;
    return selectedScheduleIds.includes(anchorId) ? selectedScheduleIds : [anchorId];
  }

  function schedulesByIds(ids: string[]) {
    return ids.map((id) => schedules.find((item) => item.id === id)).filter((item): item is ScheduleItem => Boolean(item));
  }

  function sortForClipboard(items: ScheduleItem[]) {
    return [...items].sort((a, b) => a.date.localeCompare(b.date) || members.findIndex((member) => member.id === a.memberId) - members.findIndex((member) => member.id === b.memberId) || a.start.localeCompare(b.start));
  }

  function deleteSchedules(ids: string[] = selectedScheduleIds, confirmDelete = true) {
    if (!canEditSchedule) return;
    const targetItems = schedulesByIds([...new Set(ids)]);
    if (!targetItems.length) return;
    const message = targetItems.length === 1 ? `「${targetItems[0].title}」を削除しますか？` : `選択した${targetItems.length}件の予定を削除しますか？`;
    if (confirmDelete && !window.confirm(message)) return;
    const targetIds = new Set(targetItems.map((item) => item.id));
    markMutation("予定削除", targetItems.length === 1 ? `${targetItems[0].title}を削除` : `${targetItems.length}件の予定を一括削除`, `${targetItems.length}件の予定を削除しました`);
    setSchedules((items) => items.filter((item) => !targetIds.has(item.id)));
    setSelectedScheduleIds([]);
    if (scheduleEditor?.mode === "edit" && targetIds.has(scheduleEditor.item.id)) setScheduleEditor(null);
    if (clipboard?.mode === "cut" && clipboard.items.some((item) => targetIds.has(item.id))) setClipboard(null);
    setContextMenu(null);
  }

  function selectSchedule(item: ScheduleItem, additive = false) {
    setSelectedScheduleIds((ids) => additive ? (ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id]) : [item.id]);
    setSelectedCell({ memberId: item.memberId, date: item.date });
  }

  function selectCell(target: CellTarget) {
    setSelectedScheduleIds([]);
    setSelectedCell(target);
  }

  function copySchedules(ids: string[] = selectedScheduleIds) {
    if (!canEditSchedule) return;
    const items = sortForClipboard(schedulesByIds(ids));
    if (!items.length) return;
    setClipboard({ mode: "copy", items: items.map((item) => ({ ...item })) });
    setContextMenu(null);
    setToast(`${items.length}件の予定をコピーしました。貼り付け先の日付を選択してください`);
  }

  function cutSchedules(ids: string[] = selectedScheduleIds) {
    if (!canEditSchedule) return;
    const items = sortForClipboard(schedulesByIds(ids));
    if (!items.length) return;
    setClipboard({ mode: "cut", items: items.map((item) => ({ ...item })) });
    setSelectedScheduleIds(items.map((item) => item.id));
    setContextMenu(null);
    setToast(`${items.length}件の予定を切り取りました。貼り付け先の日付を選択してください`);
  }

  function pasteSchedule(target: CellTarget | null = selectedCell) {
    if (!canEditSchedule) return;
    if (!clipboard) {
      setToast("コピーまたは切り取りした予定がありません");
      return;
    }
    if (!target) {
      setToast("貼り付け先の日付欄を選択してください");
      return;
    }
    const sourceItems = clipboard.items;
    if (!sourceItems.length) return;
    const anchor = sourceItems[0];
    const anchorMemberIndex = members.findIndex((member) => member.id === anchor.memberId);
    const targetMemberIndex = members.findIndex((member) => member.id === target.memberId);
    const transformed = sourceItems.map((item, index) => {
      const dateOffset = daysBetween(anchor.date, item.date);
      const nextDate = dateKey(addDays(new Date(`${target.date}T12:00:00`), dateOffset));
      const duration = Math.max(0, daysBetween(item.date, item.endDate || item.date));
      const sourceMemberIndex = members.findIndex((member) => member.id === item.memberId);
      const shiftedMemberIndex = anchorMemberIndex >= 0 && targetMemberIndex >= 0 && sourceMemberIndex >= 0 ? Math.max(0, Math.min(members.length - 1, targetMemberIndex + sourceMemberIndex - anchorMemberIndex)) : targetMemberIndex;
      return {
        ...item,
        id: clipboard.mode === "copy" ? `s-${Date.now()}-${index}` : item.id,
        memberId: members[shiftedMemberIndex]?.id ?? target.memberId,
        date: nextDate,
        endDate: dateKey(addDays(new Date(`${nextDate}T12:00:00`), duration)),
      };
    });
    if (clipboard.mode === "copy") {
      markMutation("予定貼り付け", `${transformed.length}件の予定を${target.date}からコピー`, `${transformed.length}件の予定を貼り付けました`);
      setSchedules((items) => [...items, ...transformed]);
    } else {
      const moved = new Map(transformed.map((item) => [item.id, item]));
      markMutation("予定移動", `${transformed.length}件の予定を${target.date}から移動`, `${transformed.length}件の予定を移動しました`);
      setSchedules((items) => items.map((item) => moved.get(item.id) ?? item));
      setClipboard(null);
    }
    setSelectedScheduleIds(transformed.map((item) => item.id));
    setSelectedCell(target);
  }

  function moveSchedule(id: string, target: CellTarget) {
    if (!canEditSchedule) return;
    const source = schedules.find((item) => item.id === id);
    if (!source) return;
    const duration = Math.max(0, daysBetween(source.date, source.endDate || source.date));
    const targetEndDate = dateKey(addDays(new Date(`${target.date}T12:00:00`), duration));
    if (source.memberId === target.memberId && source.date === target.date) return;
    const sourceMemberName = members.find((member) => member.id === source.memberId)?.name ?? "削除済みユーザー";
    const targetMemberName = members.find((member) => member.id === target.memberId)?.name ?? "削除済みユーザー";
    const sourceDateLabel = source.endDate && source.endDate !== source.date ? `${source.date} ～ ${source.endDate}` : source.date;
    const targetDateLabel = targetEndDate !== target.date ? `${target.date} ～ ${targetEndDate}` : target.date;
    setPendingMove({ scheduleId: id, title: source.title, target, targetEndDate, sourceMemberName, targetMemberName, sourceDateLabel, targetDateLabel });
  }

  function confirmScheduleMove() {
    if (!pendingMove || !canEditSchedule) return;
    const source = schedules.find((item) => item.id === pendingMove.scheduleId);
    if (!source) {
      setPendingMove(null);
      setToast("移動する予定が見つかりません");
      return;
    }
    const { scheduleId, target, targetEndDate } = pendingMove;
    markMutation("予定移動", `${source.title}を${target.date}へ移動`, "予定を移動しました");
    setSchedules((items) => items.map((item) => item.id === scheduleId ? { ...item, memberId: target.memberId, date: target.date, endDate: targetEndDate } : item));
    setSelectedScheduleIds([scheduleId]);
    setSelectedCell(target);
    setClipboard((value) => value?.mode === "cut" && value.items.some((item) => item.id === scheduleId) ? null : value);
    setPendingMove(null);
  }

  function cancelScheduleMove() {
    setPendingMove(null);
    setToast("予定の移動をキャンセルしました");
  }

  function beginPointerScheduleDrag(scheduleId: string, event: React.PointerEvent<HTMLElement>) {
    if (!canEditSchedule || event.button !== 0) return;
    pointerDragRef.current = { scheduleId, startX: event.clientX, startY: event.clientY };
  }

  useEffect(() => {
    // 標準ドラッグが安定しないMac系ブラウザーでも、ポインターの移動先セルから予定移動を開始します。
    const onPointerUp = (event: PointerEvent) => {
      const drag = pointerDragRef.current;
      pointerDragRef.current = null;
      if (!drag || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 8) return;
      const targetElement = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-schedule-drop-cell='true']");
      const memberId = targetElement?.dataset.memberId;
      const date = targetElement?.dataset.date;
      if (memberId && date) moveSchedule(drag.scheduleId, { memberId, date });
    };
    const cancelPointerDrag = () => { pointerDragRef.current = null; };
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", cancelPointerDrag);
    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", cancelPointerDrag);
    };
    // 移動元・移動先の表示名を常に最新状態から取得します。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEditSchedule, members, schedules]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (event.key === "Escape") {
        setScheduleEditor(null);
        setMemberEditor(null);
        setCategoryEditor(null);
        setContextMenu(null);
        setCellContextMenu(null);
        setPendingMove(null);
        setSelectedScheduleIds([]);
        return;
      }
      if (section !== "schedule" || scheduleEditor || pendingMove || !canEditSchedule) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && selectedScheduleIds.length) {
        event.preventDefault();
        copySchedules();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
        event.preventDefault();
        pasteSchedule();
      } else if ((event.key === "Delete" || event.key === "Backspace") && selectedScheduleIds.length) {
        event.preventDefault();
        deleteSchedules();
      } else if (event.key === "Enter" && selectedSchedule) {
        event.preventDefault();
        setScheduleEditor({ mode: "edit", item: selectedSchedule });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  // クリップボード操作関数は最新の予定一覧と選択状態を参照するため、関連状態を依存に含めています。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEditSchedule, clipboard, pendingMove, scheduleEditor, schedules, section, selectedCell, selectedSchedule, selectedScheduleIds]);

  async function saveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageUsers) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return;
    const existing = memberEditor !== "new" ? memberEditor : null;
    const member: Member = {
      id: existing?.id ?? "",
      name,
      group: String(form.get("group")) as Member["group"],
      initials: String(form.get("initials") ?? name.slice(0, 1)).trim().slice(0, 2) || name.slice(0, 1),
      color: String(form.get("color")),
      extension: String(form.get("extension") ?? ""),
    };
    setCommandPending(true);
    try {
      const account = existing ? authAccounts.find((item) => item.memberId === existing.id) : null;
      await sync.command(payload => groupWatcherApi.saveMemberAccount({
        operation: existing ? "save" : "create",
        version: payload.version,
        member,
        username: account?.username ?? (member.group === "試験室" ? "" : `member-${Date.now()}-${Math.random().toString(36).slice(2,10)}`),
        role: account?.role ?? (member.group === "試験室" ? "room" : "user"),
      }, payload.csrfToken));
      setMemberEditor(null);
      if (existing && existing.group!==member.group) {
        setSelectedScheduleIds([]);setSelectedCell(null);setClipboard(null);setContextMenu(null);setCellContextMenu(null);setPendingMove(null);
      }
      setToast(existing ? "ユーザーとログイン情報を更新しました" : "ユーザーを追加しました");
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "ユーザー情報を保存できませんでした");
    } finally { setCommandPending(false); }
  }

  async function deleteMember(member: Member) {
    if (!canManageUsers) return;
    if (member.id === currentUserId) {
      setToast("操作記録に使用中のユーザーは削除できません");
      return;
    }
    const count = schedules.filter((item) => item.memberId === member.id).length;
    const detail = count ? `\nこのユーザーの予定 ${count}件も削除されます。` : "";
    if (!window.confirm(`「${member.name}」を削除しますか？${detail}`)) return;
    setCommandPending(true);
    try {
      const account = authAccounts.find((item) => item.memberId === member.id);
      await sync.command(payload => groupWatcherApi.saveMemberAccount({ operation: "delete", version: payload.version, member, username: account?.username ?? "", role: account?.role ?? "room" }, payload.csrfToken));
      if (selectedCell?.memberId === member.id) setSelectedCell(null);
      setToast("ユーザーと関連予定を削除しました");
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "ユーザーを削除できませんでした");
    } finally { setCommandPending(false); }
  }

  function moveMember(member: Member, direction: -1 | 1) {
    if (!canManageUsers) return;
    const index = members.findIndex((item) => item.id === member.id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= members.length) return;
    markMutation("ユーザー表示順変更", `${member.name}の表示順を変更`);
    setMembers((items) => {
      const reordered = [...items];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
      return reordered;
    });
  }

  function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageUsers) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return;
    const existing = categoryEditor !== "new" ? categoryEditor : null;
    if (categories.some((category) => category.name === name && category.id !== existing?.id)) {
      setToast("同じ名前の予定種別があります");
      return;
    }
    const category: ScheduleCategory = { id: existing?.id ?? `cat-${Date.now()}`, name, color: String(form.get("color")) };
    markMutation(existing ? "予定種別編集" : "予定種別追加", category.name);
    setCategories((items) => existing ? items.map((item) => item.id === category.id ? category : item) : [...items, category]);
    if (existing && existing.name !== name) {
      setSchedules((items) => items.map((item) => item.category === existing.name ? { ...item, category: name } : item));
    }
    setCategoryEditor(null);
  }

  function deleteCategory(category: ScheduleCategory) {
    if (!canManageUsers) return;
    if (categories.length === 1) {
      setToast("予定種別は1つ以上必要です");
      return;
    }
    const usedCount = schedules.filter((item) => item.category === category.name).length;
    const fallback = categories.find((item) => item.id !== category.id)!;
    const detail = usedCount ? `\n使用中の予定 ${usedCount}件は「${fallback.name}」へ変更されます。` : "";
    if (!window.confirm(`予定種別「${category.name}」を削除しますか？${detail}`)) return;
    markMutation("予定種別削除", `${category.name}を削除`);
    setCategories((items) => items.filter((item) => item.id !== category.id));
    setSchedules((items) => items.map((item) => item.category === category.name ? { ...item, category: fallback.name } : item));
  }

  function moveCategory(category: ScheduleCategory, direction: -1 | 1) {
    if (!canManageUsers) return;
    const index = categories.findIndex((item) => item.id === category.id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= categories.length) return;
    markMutation("予定種別表示順変更", `${category.name}の表示順を変更`);
    setCategories((items) => {
      const reordered = [...items];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
      return reordered;
    });
  }

  function navigateCalendar(direction: -1 | 1) {
    setCalendarDate((value) => view === "day" ? addDays(value, direction) : view === "week" ? addDays(value, direction * 7) : addMonths(value, direction));
  }

  function openContextMenu(event: React.MouseEvent, item: ScheduleItem) {
    if (!canEditSchedule) return;
    event.preventDefault();
    event.stopPropagation();
    // 複数選択中の予定を右クリックした場合は、その選択全体を操作対象として維持します。
    if (!selectedScheduleIds.includes(item.id)) selectSchedule(item);
    setCellContextMenu(null);
    setContextMenu({ scheduleId: item.id, x: Math.min(event.clientX, window.innerWidth - 180), y: Math.min(event.clientY, window.innerHeight - 150) });
  }

  function openCellContextMenu(event: React.MouseEvent, target: CellTarget) {
    if (!canEditSchedule) return;
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    event.stopPropagation();
    selectCell(target);
    setContextMenu(null);
    setCellContextMenu({ target, x: Math.min(event.clientX, window.innerWidth - 190), y: Math.min(event.clientY, window.innerHeight - 120) });
  }

  if (!authReady) return <div className="auth-screen"><Logo /><p>共有データを読み込んでいます…</p></div>;
  if (!currentUserId) return <div className="auth-screen"><Logo /><p role="alert">{syncError || "内部サーバーへ接続できません。管理者へお問い合わせください。"}</p></div>;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Logo />
        <nav className="main-nav" aria-label="メインメニュー">
          <button className={section === "schedule" ? "active" : ""} onClick={() => setSection("schedule")}><SectionIcon symbol="▦" /><span>スケジュール</span></button>
          <button onClick={() => openRoomAvailability(publicAvailabilityUrl)}><SectionIcon symbol="▤" /><span>試験室予約</span></button>
          {canManageUsers && <button className={section === "members" ? "active" : ""} onClick={() => setSection("members")}><SectionIcon symbol="◎" /><span>ユーザー・設定</span></button>}
        </nav>

        <div className="sidebar-section">
          <p>表示グループ</p>
          {groups.slice(1).map((item) => (
            <button key={item} className={group === item ? "group-active" : ""} onClick={() => { changeGroup(item); setSection("schedule"); }}>
              <span className={`group-pip group-${item}`} />{item}<small>{members.filter((member) => member.group === item).length}</small>
            </button>
          ))}
        </div>

        <div className="admin-mode-control">
          {currentRole === "admin" ? <button disabled={commandPending || syncStatus === "offline"} onClick={exitAdminMode}>一般モードへ戻る</button> : <button disabled={commandPending || syncStatus === "offline"} onClick={() => setAdminModal("enter")}>管理者モードへ</button>}
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand"><Logo /></div>
          <label className="global-search"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="予定・メンバーを検索" aria-label="予定・メンバーを検索" /><kbd>⌘ K</kbd></label>
          <div className="topbar-actions">
            <button className="secondary-button mode-switch-button" disabled={commandPending || syncStatus === "offline"} onClick={currentRole === "admin" ? exitAdminMode : () => setAdminModal("enter")}>{currentRole === "admin" ? "一般モードへ" : "管理者モード"}</button>
            {canManageUsers && availabilityPublish && <span className={`publish-badge ${availabilityPublish.pending ? "pending" : "ok"}`} title={availabilityPublish.lastSuccessAt ? `最終送信: ${new Date(availabilityPublish.lastSuccessAt).toLocaleString("ja-JP")}` : "送信実績なし"}>{availabilityPublish.pending ? `△ 公開JSON再送待ち${availabilityPublish.consecutiveFailures ? ` (${availabilityPublish.consecutiveFailures})` : ""}` : "● 公開JSON送信済み"}</span>}
            <span className={`sync-badge ${syncStatus}`}>{syncStatus === "saved" ? "● 共有済み" : syncStatus === "saving" ? "○ 保存中" : "△ 保存失敗"}</span>
            {canManageUsers && <button className="secondary-button" onClick={() => setImportOpen(true)}>予定登録（JSON）</button>}
            {canEditSchedule && <button className="primary-button" onClick={() => openCreateSchedule()}><span>＋</span> 予定を登録</button>}
          </div>
        </header>

        {syncError && <div className="sync-error-banner" role="alert"><span>{syncError} ページを閉じたり再読み込みしたりせず、再試行してください。</span><button className="secondary-button" disabled={commandPending} onClick={retrySync}>{commandPending ? "確認中…" : "再試行"}</button></div>}

        {section === "schedule" && (
          <SchedulePage
            view={view}
            setView={setView}
            calendarDate={calendarDate}
            onPrevious={() => navigateCalendar(-1)}
            onNext={() => navigateCalendar(1)}
            onToday={() => setCalendarDate(dateAtNoon(new Date()))}
            group={group}
            setGroup={changeGroup}
            selectedMemberId={memberFilter.activeMemberId}
            onMemberChange={changeDisplayedMember}
            memberOptions={memberFilter.options}
            members={filteredMembers}
            schedules={schedules}
            categories={categories}
            holidays={holidayData?.items ?? []}
            editable={canEditSchedule}
            selectedScheduleIds={selectedScheduleIds}
            cutScheduleIds={clipboard?.mode === "cut" ? clipboard.items.map((item) => item.id) : []}
            selectedCell={selectedCell}
            onSelectCell={selectCell}
            onSelectSchedule={selectSchedule}
            onEditSchedule={(item) => setScheduleEditor({ mode: "edit", item })}
            onCreateSchedule={openCreateSchedule}
            onMoveSchedule={moveSchedule}
            onPointerDragStart={beginPointerScheduleDrag}
            onContextMenu={openContextMenu}
            onCellContextMenu={openCellContextMenu}
          />
        )}
        {section === "members" && canManageUsers && (
          <ManagementPage
            tab={managementTab}
            setTab={setManagementTab}
            members={members}
            categories={categories}
            schedules={schedules}
            onAddMember={() => setMemberEditor("new")}
            onEditMember={setMemberEditor}
            onDeleteMember={deleteMember}
            onMoveMember={moveMember}
            onAddCategory={() => setCategoryEditor("new")}
            onEditCategory={setCategoryEditor}
            onDeleteCategory={deleteCategory}
            onMoveCategory={moveCategory}
            auditLogs={auditLogs}
            onUndo={undoAudit}
            onChangeAdminPassword={() => setAdminModal("password")}
            onImportHolidays={() => setHolidayImportOpen(true)}
            onOpenDownloads={() => setDownloadsOpen(true)}
          />
        )}
      </main>

      <nav className="mobile-nav" aria-label="モバイルメニュー">
        <button className={section === "schedule" ? "active" : ""} onClick={() => setSection("schedule")}><SectionIcon symbol="▦" /><span>予定</span></button>
        {canEditSchedule && <button className="mobile-add" onClick={() => openCreateSchedule()} aria-label="予定を登録">＋</button>}
        <button onClick={() => openRoomAvailability(publicAvailabilityUrl)}><SectionIcon symbol="▤" /><span>予約</span></button>
        {canManageUsers && <button className={section === "members" ? "active" : ""} onClick={() => setSection("members")}><SectionIcon symbol="◎" /><span>設定</span></button>}
      </nav>

      {pendingMove && <MoveConfirmationModal move={pendingMove} onCancel={cancelScheduleMove} onConfirm={confirmScheduleMove} />}
      {importOpen && currentRole === "admin" && <ScheduleImportModal members={members} categories={categories} onClose={() => setImportOpen(false)} onPreview={previewScheduleImport} onImport={applyScheduleImport} />}
      {holidayImportOpen && currentRole === "admin" && holidayData && <HolidayImportModal data={holidayData} onClose={() => setHolidayImportOpen(false)} onPreview={previewHolidayImport} onImport={applyHolidayImport} />}
      {downloadsOpen && currentRole === "admin" && <JsonDownloadsModal publishStatus={availabilityPublish} onClose={() => setDownloadsOpen(false)} onInspect={inspectDownloads} onDownload={downloadJson} />}
      {adminModal === "enter" && <AdminModeModal configured={adminModePasswordConfigured} onClose={() => setAdminModal(null)} onSubmit={enterAdminMode} />}
      {adminModal === "password" && currentRole === "admin" && <AdminPasswordModal onClose={() => setAdminModal(null)} onSubmit={changeAdminPassword} />}
      {scheduleEditor && canEditSchedule && <ScheduleModal editor={scheduleEditor} members={members} categories={categories} onClose={() => setScheduleEditor(null)} onSubmit={saveSchedule} onDelete={scheduleEditor.mode === "edit" ? () => deleteSchedules([scheduleEditor.item.id]) : undefined} />}
      {memberEditor && canManageUsers && <MemberModal member={memberEditor === "new" ? null : memberEditor} onClose={() => setMemberEditor(null)} onSubmit={saveMember} />}
      {categoryEditor && canManageUsers && <CategoryModal category={categoryEditor === "new" ? null : categoryEditor} onClose={() => setCategoryEditor(null)} onSubmit={saveCategory} />}
      {contextMenu && canEditSchedule && (
        <div className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onPointerDown={(event) => event.stopPropagation()} role="menu">
          <button role="menuitem" onClick={() => copySchedules(actionScheduleIds(contextMenu.scheduleId))}><span>□</span>コピー<kbd>Ctrl+C</kbd></button>
          <button role="menuitem" onClick={() => cutSchedules(actionScheduleIds(contextMenu.scheduleId))}><span>✂</span>切り取り</button>
          <hr />
          <button className="danger" role="menuitem" onClick={() => deleteSchedules(actionScheduleIds(contextMenu.scheduleId))}><span>×</span>削除<kbd>Delete</kbd></button>
        </div>
      )}
      {cellContextMenu && canEditSchedule && (
        <div className="context-menu cell-context-menu" style={{ left: cellContextMenu.x, top: cellContextMenu.y }} onPointerDown={(event) => event.stopPropagation()} role="menu">
          <button role="menuitem" onClick={() => { openCreateSchedule(cellContextMenu.target); setCellContextMenu(null); }}><span>＋</span>新規予定作成</button>
          <button role="menuitem" disabled={!clipboard} onClick={() => { pasteSchedule(cellContextMenu.target); setCellContextMenu(null); }}><span>□</span>貼り付け<kbd>Ctrl+V</kbd></button>
        </div>
      )}
      {toast && <div className="toast" role="status"><span>✓</span>{toast}</div>}
    </div>
  );
}

type CalendarInteractionProps = {
  holidays: Holiday[];
  editable: boolean;
  members: Member[];
  schedules: ScheduleItem[];
  categories: ScheduleCategory[];
  selectedScheduleIds: string[];
  cutScheduleIds: string[];
  selectedCell: CellTarget | null;
  onSelectCell: (target: CellTarget) => void;
  onSelectSchedule: (item: ScheduleItem, additive?: boolean) => void;
  onEditSchedule: (item: ScheduleItem) => void;
  onCreateSchedule: (target?: Partial<CellTarget>) => void;
  onMoveSchedule: (id: string, target: CellTarget) => void;
  onPointerDragStart: (id: string, event: React.PointerEvent<HTMLElement>) => void;
  onContextMenu: (event: React.MouseEvent, item: ScheduleItem) => void;
  onCellContextMenu: (event: React.MouseEvent, target: CellTarget) => void;
};

function SchedulePage({ view, setView, calendarDate, onPrevious, onNext, onToday, group, setGroup, selectedMemberId, onMemberChange, memberOptions, members, schedules, categories, ...interactions }: CalendarInteractionProps & {
  view: CalendarView;
  setView: (view: CalendarView) => void;
  calendarDate: Date;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  group: string;
  setGroup: (group: string) => void;
  selectedMemberId: string;
  onMemberChange: (memberId: string) => void;
  memberOptions: Member[];
}) {
  return (
    <div className="page-layout schedule-page">
      <section className="content-column">
        <div className="page-heading">
          <div><span className="eyebrow">SCHEDULE</span><h1>みんなの予定</h1><p>{formatPeriod(calendarDate, view)} ・ <b>{members.length}名を表示中</b></p></div>
          {interactions.editable && <button className="compact-add" onClick={() => interactions.onCreateSchedule({ date: dateKey(calendarDate) })}>＋ 予定を登録</button>}
        </div>

        <div className="schedule-toolbar">
          <div className="date-navigation">
            <button aria-label="前の期間" onClick={onPrevious}>‹</button>
            <button className="today-button" onClick={onToday}>{view === "day" ? "今日" : view === "week" ? "今週" : "今月"}</button>
            <button aria-label="次の期間" onClick={onNext}>›</button>
            <strong>{formatPeriod(calendarDate, view)}</strong>
          </div>
          <div className="toolbar-right">
            <label className="group-select"><span className="filter-icon" aria-hidden="true">≡</span><select value={group} onChange={(event) => setGroup(event.target.value)} aria-label="表示グループ">{groups.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="group-select member-select"><span>表示ユーザー</span><select value={selectedMemberId} onChange={(event) => onMemberChange(event.target.value)} aria-label="表示ユーザー" title={memberOptions.find(member => member.id === selectedMemberId)?.name ?? "全員"}><option value="">全員</option>{memberOptions.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
            <div className="view-switch" aria-label="カレンダー表示">
              <button className={view === "day" ? "active" : ""} onClick={() => setView("day")}>日</button>
              <button className={view === "week" ? "active" : ""} onClick={() => setView("week")}>週</button>
              <button className={view === "month" ? "active" : ""} onClick={() => setView("month")}>月</button>
            </div>
          </div>
        </div>

        {members.length === 0 ? <EmptyState>条件に一致するメンバーはいません</EmptyState> : view === "week" ? <WeekGrid calendarDate={calendarDate} {...interactions} members={members} schedules={schedules} categories={categories} /> : view === "day" ? <DayView calendarDate={calendarDate} {...interactions} members={members} schedules={schedules} categories={categories} /> : <MonthView calendarDate={calendarDate} {...interactions} members={members} schedules={schedules} categories={categories} />}

        <div className="calendar-footer">
          {categories.map((category) => <span key={category.id}><i className="legend" style={{ background: category.color }} />{category.name}</span>)}
          <span><b>◆</b> メモあり</span><span><b>鍵</b> 非公開</span>
        </div>
        {interactions.editable ? <div className="shortcut-guide"><b>操作:</b> <kbd>Shift</kbd>＋クリックで複数選択 ・ 日付／別予定を通常クリックまたは <kbd>Esc</kbd> で解除 ・ 日付欄をダブルクリックで登録 ・ 右クリックでコピー／切り取り／削除 ・ <kbd>Ctrl+C</kbd> <kbd>Ctrl+V</kbd> <kbd>Delete</kbd></div> : <div className="shortcut-guide"><b>閲覧専用:</b> 予定の追加・編集・移動・コピー・削除はできません。</div>}
      </section>
    </div>
  );
}

function ScheduleEventButton({ item, categories, selected, cutting, editable, compact = false, onSelect, onEdit, onPointerDragStart, onContextMenu }: {
  item: ScheduleItem;
  categories: ScheduleCategory[];
  selected: boolean;
  cutting: boolean;
  editable: boolean;
  compact?: boolean;
  onSelect: (item: ScheduleItem, additive?: boolean) => void;
  onEdit: (item: ScheduleItem) => void;
  onPointerDragStart: (id: string, event: React.PointerEvent<HTMLElement>) => void;
  onContextMenu: (event: React.MouseEvent, item: ScheduleItem) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      className={`${compact ? "month-event" : "schedule-event"} ${selected ? "selected" : ""} ${cutting ? "cutting" : ""}`}
      style={categoryStyle(item.category, categories)}
      aria-pressed={selected}
      draggable={editable}
      onPointerDown={(event) => onPointerDragStart(item.id, event)}
      onDragStart={(event) => { if (!editable) { event.preventDefault(); return; } event.dataTransfer.setData("text/group-watcher-schedule", item.id); event.dataTransfer.setData("text/plain", item.id); event.dataTransfer.effectAllowed = "move"; if (!selected) onSelect(item); }}
      onClick={(event) => { event.stopPropagation(); onSelect(item, event.shiftKey); }}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(item, event.shiftKey); } }}
      onDoubleClick={(event) => { if (editable) { event.stopPropagation(); onEdit(item); } }}
      onContextMenu={(event) => { if (editable) onContextMenu(event, item); }}
      title={`${item.timePreset === "all-day" ? "終日" : `${item.start}–${item.end}`} ${item.title}${item.location ? `／場所：${item.location}` : ""}${editable ? "（ダブルクリックで編集）" : ""}`}
    >
      {compact ? <><i />{scheduleTimeLabel(item)} {item.private ? "【非】" : ""}{item.title}</> : <><time>{scheduleTimeLabel(item)}{item.endDate && item.endDate !== item.date ? "・複数日" : ""}</time><strong>{item.private ? "【非】" : ""}{item.title}</strong>{item.memo && <span className="memo-mark">◆</span>}</>}
    </div>
  );
}

function DropCell({ target, selected, editable, className, onSelectCell, onCreateSchedule, onMoveSchedule, onCellContextMenu, children }: {
  target: CellTarget;
  selected: boolean;
  editable: boolean;
  className: string;
  onSelectCell: (target: CellTarget) => void;
  onCreateSchedule: (target: CellTarget) => void;
  onMoveSchedule: (id: string, target: CellTarget) => void;
  onCellContextMenu: (event: React.MouseEvent, target: CellTarget) => void;
  children: React.ReactNode;
}) {
  return (
    <div
      data-schedule-drop-cell="true"
      data-member-id={target.memberId}
      data-date={target.date}
      className={`${className} ${selected ? "selected-cell" : ""}`}
      onClick={() => onSelectCell(target)}
      onDoubleClick={(event) => {
        if (editable && !(event.target as HTMLElement).closest("button")) onCreateSchedule(target);
      }}
      onContextMenu={(event) => { if (editable) onCellContextMenu(event, target); }}
      onDragOver={(event) => { if (editable) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
      onDrop={(event) => { if (!editable) return; event.preventDefault(); const id = event.dataTransfer.getData("text/group-watcher-schedule") || event.dataTransfer.getData("text/plain"); if (id) onMoveSchedule(id, target); }}
    >{children}</div>
  );
}

function WeekGrid({ calendarDate, holidays, members, schedules, categories, editable, selectedScheduleIds, cutScheduleIds, selectedCell, onSelectCell, onSelectSchedule, onEditSchedule, onCreateSchedule, onMoveSchedule, onPointerDragStart, onContextMenu, onCellContextMenu }: CalendarInteractionProps & { calendarDate: Date }) {
  const dates = weekDates(calendarDate);
  const today = dateAtNoon(new Date());
  return (
    <div className="week-grid-wrap">
      <div className="week-grid seven-days">
        <div className="week-header-row">
          <div className="corner-cell"><span>メンバー</span><small>月曜始まり</small></div>
          {dates.map((date) => { const holiday = holidays.find((item) => item.date === dateKey(date)); return <div className={`day-header ${sameDate(date, today) ? "is-today" : ""} ${date.getDay() === 0 || date.getDay() === 6 ? "weekend" : ""} ${holiday ? "holiday" : ""}`} key={dateKey(date)}><b>{weekdayNames[date.getDay()]}</b><span>{date.getDate()}</span>{holiday && <small>{holiday.name}</small>}</div>; })}
        </div>
        {members.map((member) => (
          <div className="member-schedule-row" key={member.id}>
            <div className="member-cell"><Avatar member={member} small /><span><b>{member.name}</b><small>{member.group}</small></span></div>
            {dates.map((date) => {
              const key = dateKey(date);
              const target = { memberId: member.id, date: key };
              const holiday = holidays.some((item) => item.date === key);
              const items = schedules.filter((item) => item.memberId === member.id && scheduleOccursOn(item, key)).sort((a, b) => a.start.localeCompare(b.start));
              return (
                <DropCell key={key} target={target} editable={editable} selected={selectedCell?.memberId === member.id && selectedCell.date === key} className={`schedule-cell ${sameDate(date, today) ? "is-today" : ""} ${date.getDay() === 0 || date.getDay() === 6 ? "weekend" : ""} ${holiday ? "holiday" : ""}`} onSelectCell={onSelectCell} onCreateSchedule={onCreateSchedule} onMoveSchedule={onMoveSchedule} onCellContextMenu={onCellContextMenu}>
                  {items.map((item) => <ScheduleEventButton key={item.id} item={item} categories={categories} editable={editable} selected={selectedScheduleIds.includes(item.id)} cutting={cutScheduleIds.includes(item.id)} onSelect={onSelectSchedule} onEdit={onEditSchedule} onPointerDragStart={onPointerDragStart} onContextMenu={onContextMenu} />)}
                </DropCell>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function DayView({ calendarDate, holidays, members, schedules, categories, editable, selectedScheduleIds, cutScheduleIds, selectedCell, onSelectCell, onSelectSchedule, onEditSchedule, onCreateSchedule, onMoveSchedule, onPointerDragStart, onContextMenu, onCellContextMenu }: CalendarInteractionProps & { calendarDate: Date }) {
  const key = dateKey(calendarDate);
  const holiday = holidays.find((item) => item.date === key);
  return (
    <div className="day-view">
      <div className={`day-view-heading ${holiday ? "holiday" : ""}`}><span>{formatLongDate(calendarDate)}</span>{holiday && <em>{holiday.name}</em>}<small>ダブルクリック／右クリックで予定登録</small></div>
      {members.map((member) => {
        const target = { memberId: member.id, date: key };
        const items = schedules.filter((item) => item.memberId === member.id && scheduleOccursOn(item, key)).sort((a, b) => a.start.localeCompare(b.start));
        return (
          <div className="day-member" key={member.id}>
            <div className="day-member-profile"><Avatar member={member} small /><span><b>{member.name}</b><small>{member.group}</small></span></div>
            <DropCell target={target} editable={editable} selected={selectedCell?.memberId === member.id && selectedCell.date === key} className={`day-events ${holiday ? "holiday" : ""}`} onSelectCell={onSelectCell} onCreateSchedule={onCreateSchedule} onMoveSchedule={onMoveSchedule} onCellContextMenu={onCellContextMenu}>
              {items.length ? items.map((item) => <ScheduleEventButton key={item.id} item={item} categories={categories} editable={editable} selected={selectedScheduleIds.includes(item.id)} cutting={cutScheduleIds.includes(item.id)} onSelect={onSelectSchedule} onEdit={onEditSchedule} onPointerDragStart={onPointerDragStart} onContextMenu={onContextMenu} />) : <span className="no-plan">予定はありません</span>}
            </DropCell>
          </div>
        );
      })}
    </div>
  );
}

function MonthView({ calendarDate, holidays, members, schedules, categories, editable, selectedScheduleIds, cutScheduleIds, selectedCell, onSelectCell, onSelectSchedule, onEditSchedule, onCreateSchedule, onMoveSchedule, onPointerDragStart, onContextMenu, onCellContextMenu }: CalendarInteractionProps & { calendarDate: Date }) {
  const dates = monthGridDates(calendarDate);
  const today = dateAtNoon(new Date());
  const visibleMemberIds = new Set(members.map((member) => member.id));
  const fallbackMemberId = selectedCell?.memberId && members.some((member) => member.id === selectedCell.memberId) ? selectedCell.memberId : members[0]?.id ?? "";
  return (
    <div className="month-view">
      <div className="month-weekdays">{["月", "火", "水", "木", "金", "土", "日"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="month-days">
        {dates.map((date) => {
          const key = dateKey(date);
          const inMonth = date.getMonth() === calendarDate.getMonth();
          const target = { memberId: fallbackMemberId, date: key };
          const items = schedules.filter((item) => scheduleOccursOn(item, key) && visibleMemberIds.has(item.memberId)).sort((a, b) => a.start.localeCompare(b.start));
          const holiday = holidays.find((item) => item.date === key);
          return (
            <DropCell key={key} target={target} editable={editable} selected={selectedCell?.date === key} className={`month-day ${!inMonth ? "outside" : ""} ${sameDate(date, today) ? "today" : ""} ${date.getDay() === 0 || date.getDay() === 6 ? "weekend" : ""} ${holiday ? "holiday" : ""}`} onSelectCell={onSelectCell} onCreateSchedule={onCreateSchedule} onMoveSchedule={onMoveSchedule} onCellContextMenu={onCellContextMenu}>
              <b>{date.getDate()}</b>
              {holiday && <small className="holiday-name">{holiday.name}</small>}
              {items.slice(0, 4).map((item) => <ScheduleEventButton compact key={item.id} item={item} categories={categories} editable={editable} selected={selectedScheduleIds.includes(item.id)} cutting={cutScheduleIds.includes(item.id)} onSelect={onSelectSchedule} onEdit={onEditSchedule} onPointerDragStart={onPointerDragStart} onContextMenu={onContextMenu} />)}
              {items.length > 4 && <span className="more-events">ほか {items.length - 4}件</span>}
            </DropCell>
          );
        })}
      </div>
    </div>
  );
}

function ManagementPage({ tab, setTab, members, categories, schedules, auditLogs, onUndo, onAddMember, onEditMember, onDeleteMember, onMoveMember, onAddCategory, onEditCategory, onDeleteCategory, onMoveCategory, onChangeAdminPassword, onImportHolidays, onOpenDownloads }: {
  tab: ManagementTab;
  setTab: (tab: ManagementTab) => void;
  members: Member[];
  categories: ScheduleCategory[];
  schedules: ScheduleItem[];
  auditLogs: AuditEntry[];
  onUndo: (entry: AuditEntry) => void;
  onAddMember: () => void;
  onEditMember: (member: Member) => void;
  onDeleteMember: (member: Member) => void;
  onMoveMember: (member: Member, direction: -1 | 1) => void;
  onAddCategory: () => void;
  onEditCategory: (category: ScheduleCategory) => void;
  onDeleteCategory: (category: ScheduleCategory) => void;
  onMoveCategory: (category: ScheduleCategory, direction: -1 | 1) => void;
  onChangeAdminPassword: () => void;
  onImportHolidays: () => void;
  onOpenDownloads: () => void;
}) {
  const addAction = tab === "members" ? onAddMember : tab === "categories" ? onAddCategory : null;
  return (
    <div className="standard-page management-page">
      <div className="page-heading"><div><span className="eyebrow">ADMIN MODE</span><h1>ユーザー・試験室・予定種別管理</h1><p>管理者モードで、利用者と試験室、予定種別を管理します</p></div><div className="page-heading-actions"><button className="secondary-button" onClick={onOpenDownloads}>バックアップファイル取得</button><button className="secondary-button" onClick={onImportHolidays}>祝日登録（CSV）</button><button className="secondary-button" onClick={onChangeAdminPassword}>管理者パスワード変更</button>{addAction && <button className="primary-button" onClick={addAction}>＋ {tab === "members" ? "ユーザー・試験室を追加" : "予定種別を追加"}</button>}</div></div>
      <div className="management-tabs"><button className={tab === "members" ? "active" : ""} onClick={() => setTab("members")}>ユーザー <span>{members.length}</span></button><button className={tab === "categories" ? "active" : ""} onClick={() => setTab("categories")}>予定種別 <span>{categories.length}</span></button><button className={tab === "audit" ? "active" : ""} onClick={() => setTab("audit")}>操作履歴 <span>{auditLogs.length}</span></button></div>
      {tab === "members" ? (
        <div className="members-table-wrap"><table className="members-table"><thead><tr><th>表示順</th><th>ユーザー／試験室</th><th>種別</th><th>内線</th><th>操作</th></tr></thead><tbody>{members.map((member, index) => <tr key={member.id}><td><div className="order-control"><b>{index + 1}</b><button type="button" aria-label={`${member.name}を上へ`} disabled={index === 0} onClick={() => onMoveMember(member, -1)}>↑</button><button type="button" aria-label={`${member.name}を下へ`} disabled={index === members.length - 1} onClick={() => onMoveMember(member, 1)}>↓</button></div></td><td><Avatar member={member} small /><b>{member.name}</b></td><td><span className={`role-badge ${member.group === "試験室" ? "room" : "user"}`}>{member.group === "試験室" ? "試験室" : "一般ユーザー"}</span></td><td><span>{member.extension || "—"}</span></td><td className="table-actions"><button onClick={() => onEditMember(member)}>編集</button><button className="danger" onClick={() => onDeleteMember(member)}>削除</button></td></tr>)}</tbody></table></div>
      ) : tab === "categories" ? (
        <div className="category-management-list">{categories.map((category, index) => <article key={category.id}><div className="order-control category-order"><b>{index + 1}</b><button type="button" aria-label={`${category.name}を上へ`} disabled={index === 0} onClick={() => onMoveCategory(category, -1)}>↑</button><button type="button" aria-label={`${category.name}を下へ`} disabled={index === categories.length - 1} onClick={() => onMoveCategory(category, 1)}>↓</button></div><span className="category-swatch" style={{ background: category.color }} /><div><h2>{category.name}</h2><p>使用中の予定 {schedules.filter((item) => item.category === category.name).length}件</p></div><button onClick={() => onEditCategory(category)}>編集</button><button className="danger" onClick={() => onDeleteCategory(category)}>削除</button></article>)}</div>
      ) : (
        <div className="audit-list">{auditLogs.length ? auditLogs.map((entry) => <article key={entry.id}><span className="audit-icon">↺</span><div><b>{entry.summary}</b><small>{entry.actorLabel} ・ {new Date(entry.createdAt).toLocaleString("ja-JP")}</small></div><em>{entry.action}</em>{entry.canUndo && <button onClick={() => onUndo(entry)}>取り消す</button>}</article>) : <EmptyState>操作履歴はまだありません</EmptyState>}</div>
      )}
    </div>
  );
}

function ModalShell({ title, eyebrow, onClose, children }: { title: string; eyebrow: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><header><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div><button onClick={onClose} aria-label="閉じる">×</button></header>{children}</section></div>;
}

function JsonDownloadsModal({ publishStatus, onClose, onInspect, onDownload }: {
  publishStatus: AvailabilityPublishStatus | null;
  onClose: () => void;
  onInspect: () => Promise<JsonDownloadInfo[]>;
  onDownload: (kind: JsonDownloadKind) => Promise<void>;
}) {
  const [files, setFiles] = useState<JsonDownloadInfo[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const inspectRef = useRef(onInspect);
  useEffect(() => {
    let active = true;
    void inspectRef.current().then(result => { if (active) setFiles(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "ファイル情報を取得できません"); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function refresh() {
    setBusy(true); setError("");
    try { setFiles(await onInspect()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "ファイル情報を取得できません"); }
    finally { setBusy(false); }
  }
  async function download(kind: JsonDownloadKind) {
    setBusy(true); setError(""); setMessage("");
    try {
      await onDownload(kind);
      setMessage("ブラウザへ保存要求を送信しました。ダウンロード先を確認してください。");
      try { setFiles(await onInspect()); }
      catch { setError("ダウンロード後の情報更新に失敗しました。保存されたファイルはブラウザで確認してください。"); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "ダウンロードに失敗しました"); }
    finally { setBusy(false); }
  }
  const timestamp = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "—";
  return <ModalShell title="JSONファイルをダウンロード" eyebrow="ADMIN DOWNLOADS" onClose={() => { if (!busy) onClose(); }}>
    <div className="modal-form">
      <p className="modal-guidance full">保存済みファイルを取得します。この操作でバックアップを作り直したり、Tamanegiのファイルを読み戻したりはしません。</p>
      <p className="form-notice full">バックアップは毎日22時作成の最新1世代で、作成時点の対象開始日以降に終了する予定を含みます。件名・メモ・認証ハッシュ等を含むため非公開で保管し、GitHubや公開フォルダへ置かないでください。</p>
      <p className="modal-guidance full">公開JSONはOriginの生成済みファイルです。配信状態：{publishStatus?.pending === false ? "送信済み（実際の公開画面も別途確認してください）" : "再送待ち／未確認。Tamanegiの内容と異なる可能性があります"}</p>
      <div className="download-files full">{files.map(file => <article className="download-file" key={file.kind}>
        <h3>{file.title}</h3><p><code>{file.filename}</code></p>
        {file.ready ? <><p>作成日時：{timestamp(file.updatedAt)}（日本時間） ／ {file.bytes?.toLocaleString()}バイト</p>
          {file.fromDate && <p>対象開始日：{file.fromDate} ／ 予定{file.count}件</p>}
          {file.rangeStart && <p>対象期間：{file.rangeStart}〜{file.rangeEnd}</p>}
          {file.kind === "holidays" && <p>登録済み祝日：{file.count}件（収録済み全祝日年）</p>}
          {file.sourceVersion !== undefined && <p>元データ版：{file.sourceVersion}</p>}
        </> : <p role="status">{file.error}</p>}
        <button type="button" className="secondary-button" disabled={busy || !file.ready} onClick={() => { void download(file.kind); }}>ダウンロード</button>
      </article>)}</div>
      <p className="modal-guidance full">画面取得の上限：バックアップ16MiB、空き状況128KiB、祝日1MiB。上限を超えた場合はサーバー管理者に直接取得を依頼してください。</p>
      {busy && <p className="full" role="status">処理中…</p>}
      {message && <p className="full" role="status">{message}</p>}
      {error && <p className="form-notice error full" role="alert">{error}</p>}
      <footer><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>閉じる</button><button type="button" className="primary-button" disabled={busy} onClick={() => { void refresh(); }}>情報を更新</button></footer>
    </div>
  </ModalShell>;
}

function HolidayImportModal({ data, onClose, onPreview, onImport }: {
  data: SchedulerHolidays;
  onClose: () => void;
  onPreview: (file: File) => Promise<HolidayImportPreview>;
  onImport: (file: File, preview: HolidayImportPreview) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<HolidayImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const years = Object.keys(data.years).sort();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > 1048576) { setError("CSVは1MiB以下にしてください"); return; }
    setBusy(true); setError("");
    try {
      if (preview) await onImport(file, preview);
      else setPreview(await onPreview(file));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "祝日の取込に失敗しました");
      setPreview(null);
    } finally { setBusy(false); }
  }
  return <ModalShell title="祝日CSVを取り込む" eyebrow="SCHEDULER HOLIDAYS" onClose={() => { if (!busy) onClose(); }}>
    <form className="modal-form" onSubmit={submit}>
      <p className="modal-guidance full">内閣府公式CSVを選び、内容確認後に未登録の日付だけを追加します。既存の祝日は削除・上書きしません。公開用祝日JSONも出力し、配信担当がTamanegiへ送信します。配信失敗時も内部の追加内容は保持します。</p>
      <div className="import-preview full"><p>登録済み：{data.count}件 ／ {years[0]}〜{years.at(-1)}年</p><p>データ更新日時：{new Date(data.updatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}（日本時間）</p><details><summary>登録されている年と件数</summary><div className="import-preview-scroll"><ul>{years.map(year => <li key={year}>{year}年：{data.years[year]}件</li>)}</ul></div></details></div>
      <p className="modal-guidance full"><a href="https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html" target="_blank" rel="noreferrer">内閣府「国民の祝日」</a>からCSVを保存して選択してください。CP932／UTF-8に対応。ファイルに含まれない将来年は自動計算しません。</p>
      <label className="field full"><span>祝日CSV（最大1MiB・10000件）</span><input type="file" accept=".csv,text/csv" disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); setPreview(null); setError(""); }} required /></label>
      {preview && <div className="import-preview full" aria-live="polite">
        <p>全{preview.count}件：追加 {preview.added}件 ／ 登録済み {preview.skipped}件 ／ 名称の相違 {preview.conflictCount}件</p>
        <p>「追加する」を押すまで祝日は追加されません。以下は追加候補の先頭{preview.items.length}件です。</p>
        <div className="import-preview-scroll"><table><thead><tr><th>日付</th><th>祝日名</th></tr></thead><tbody>{preview.items.map(item => <tr key={item.date}><td>{item.date}</td><td>{item.name}</td></tr>)}</tbody></table></div>
        {preview.conflictCount > 0 && <><p role="status">同じ日付で名称が異なる{preview.conflictCount}件は追加せず、現在の名称を維持します（先頭{preview.conflicts.length}件を表示）。訂正が必要な場合は管理者へご相談ください。</p><div className="import-preview-scroll"><table><thead><tr><th>日付</th><th>現在の名称（維持）</th><th>CSVの名称</th></tr></thead><tbody>{preview.conflicts.map(item => <tr key={item.date}><td>{item.date}</td><td>{item.existingName}</td><td>{item.name}</td></tr>)}</tbody></table></div></>}
      </div>}
      {error && <p className="form-notice error full" role="alert">{error}</p>}
      <footer><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>閉じる</button><button type="submit" className="primary-button" disabled={!file || busy || preview?.added === 0}>{busy ? "処理中…" : preview ? `${preview.added}件を追加する` : "内容を確認する"}</button></footer>
    </form>
  </ModalShell>;
}

function ScheduleImportModal({ members, categories, onClose, onPreview, onImport }: {
  members: Member[];
  categories: ScheduleCategory[];
  onClose: () => void;
  onPreview: (file: File) => Promise<ScheduleImportPreview>;
  onImport: (file: File, preview: ScheduleImportPreview) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ScheduleImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > 1048576) { setError("JSONは1MiB以下にしてください"); return; }
    setBusy(true); setError("");
    try {
      if (preview) await onImport(file, preview);
      else setPreview(await onPreview(file));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "取込に失敗しました");
      setPreview(null);
    } finally { setBusy(false); }
  }
  return <ModalShell title="JSONから予定を一括登録" eyebrow="SCHEDULE IMPORT" onClose={() => { if (!busy) onClose(); }}>
    <form className="modal-form" onSubmit={submit}>
      <p className="modal-guidance full">既存の予定を残し、ファイル内の予定を追加します。ユーザー・試験室・予定種別は先に登録してください。アカウントやパスワードは変更しません。</p>
      <label className="field full"><span>JSONファイル（最大1MiB・5000件）</span><input type="file" accept=".json,application/json" disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); setPreview(null); setError(""); }} required /></label>
      <p className="modal-guidance full">形式：予定の配列、&#123;"schedules": [...]&#125;、または本システムのバックアップJSON。予定IDを省略した場合は自動生成します。同じID・同じ内容は登録済みとして除外し、内容が異なる場合は全件を中止します。</p>
      <details className="modal-guidance full"><summary>取込に使うユーザーID・予定種別を確認</summary><p>memberIdは社内入口の3桁IDではなく、次の内部IDを指定します。</p><ul>{members.map(member => <li key={member.id}>{member.id}：{member.name}</li>)}</ul><p>category：{categories.map(category => category.name).join("、")}</p></details>
      {preview && <div className="import-preview full" aria-live="polite">
        <p>全{preview.count}件：新規登録 {preview.added}件 ／ 登録済み {preview.skipped}件</p>
        <p>以下は先頭{preview.items.length}件です。「登録する」を押すまでDBは変更されません。</p>
        <div className="import-preview-scroll"><table><thead><tr><th>ユーザー・試験室</th><th>日付・時間</th><th>予定名・種別</th></tr></thead><tbody>{preview.items.map(item => <tr key={item.id}><td>{item.memberName}</td><td>{item.date}〜{item.endDate}<br />{item.start}〜{item.end}</td><td>{item.title}<br />{item.category}</td></tr>)}</tbody></table></div>
      </div>}
      {error && <p className="form-notice error full" role="alert">{error}</p>}
      <footer><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>閉じる</button><button type="submit" className="primary-button" disabled={!file || busy || preview?.added === 0}>{busy ? "処理中…" : preview ? `${preview.added}件を登録する` : "内容を確認する"}</button></footer>
    </form>
  </ModalShell>;
}

function AdminModeModal({ configured, onClose, onSubmit }: { configured: boolean; onClose: () => void; onSubmit: (password: string) => Promise<void> }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    setSubmitting(true);
    setError("");
    try { await onSubmit(password); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "管理者モードへ切り替えられませんでした"); }
    finally { setSubmitting(false); }
  }
  return (
    <ModalShell title="管理者モードへ切り替え" eyebrow="ADMIN MODE" onClose={onClose}>
      <form className="modal-form compact-form" onSubmit={submit}>
        <p className="modal-guidance full">ユーザー・試験室の管理機能を使用するには、管理者パスワードを入力してください。</p>
        <label className="field full"><span>管理者パスワード</span><input name="password" type="password" autoComplete="current-password" autoFocus disabled={!configured} required /></label>
        {!configured && <p className="form-notice error full">管理者パスワードが未設定です。サーバー管理者による初期設定が必要です。</p>}
        {error && <p className="form-notice error full" role="alert">{error}</p>}
        <footer><button type="button" className="secondary-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button" disabled={!configured || submitting}>{submitting ? "確認中…" : "管理者モードへ"}</button></footer>
      </form>
    </ModalShell>
  );
}

function AdminPasswordModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (currentPassword: string, newPassword: string) => Promise<void> }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmation = String(form.get("confirmation") ?? "");
    if (newPassword !== confirmation) { setError("新しいパスワードが一致しません"); return; }
    setSubmitting(true);
    setError("");
    try { await onSubmit(currentPassword, newPassword); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "管理者パスワードを変更できませんでした"); }
    finally { setSubmitting(false); }
  }
  return (
    <ModalShell title="管理者パスワード変更" eyebrow="ADMIN SECURITY" onClose={onClose}>
      <form className="modal-form compact-form" onSubmit={submit}>
        <p className="modal-guidance full">8〜128文字の新しいパスワードを設定してください。</p>
        <label className="field full"><span>現在のパスワード</span><input name="currentPassword" type="password" autoComplete="current-password" autoFocus required /></label>
        <label className="field full"><span>新しいパスワード</span><input name="newPassword" type="password" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
        <label className="field full"><span>新しいパスワード（確認）</span><input name="confirmation" type="password" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
        {error && <p className="form-notice error full" role="alert">{error}</p>}
        <footer><button type="button" className="secondary-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button" disabled={submitting}>{submitting ? "変更中…" : "パスワードを変更"}</button></footer>
      </form>
    </ModalShell>
  );
}

function MoveConfirmationModal({ move, onCancel, onConfirm }: { move: PendingMoveState; onCancel: () => void; onConfirm: () => void }) {
  return (
    <ModalShell title="予定の移動確認" eyebrow="CONFIRM MOVE" onClose={onCancel}>
      <div className="move-confirmation">
        <p><b>「{move.title}」</b>を移動しますか？</p>
        <dl>
          <div><dt>移動元</dt><dd><b>{move.sourceMemberName}</b><span>{move.sourceDateLabel}</span></dd></div>
          <div><dt>移動先</dt><dd><b>{move.targetMemberName}</b><span>{move.targetDateLabel}</span></dd></div>
        </dl>
        <footer><button type="button" className="secondary-button" onClick={onCancel}>キャンセル</button><button type="button" className="primary-button" onClick={onConfirm}>移動する</button></footer>
      </div>
    </ModalShell>
  );
}

function ScheduleModal({ editor, members, categories, onClose, onSubmit, onDelete }: { editor: EditorState; members: Member[]; categories: ScheduleCategory[]; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onDelete?: () => void }) {
  const item = editor.mode === "edit" ? editor.item : null;
  const initialPreset: NonNullable<ScheduleItem["timePreset"]> = item ? (item.timePreset ?? (item.start === "00:00" && item.end === "23:59" ? "all-day" : item.start === "09:00" && item.end === "12:00" ? "morning" : item.start === "13:00" && item.end === "17:00" ? "afternoon" : "custom")) : "all-day";
  const [timePreset, setTimePreset] = useState(initialPreset);
  const [startTime, setStartTime] = useState(item?.start ?? "00:00");
  const [endTime, setEndTime] = useState(item?.end ?? "23:59");

  function changeTimePreset(value: NonNullable<ScheduleItem["timePreset"]>) {
    setTimePreset(value);
    if (value === "all-day") { setStartTime("00:00"); setEndTime("23:59"); }
    if (value === "morning") { setStartTime("09:00"); setEndTime("12:00"); }
    if (value === "afternoon") { setStartTime("13:00"); setEndTime("17:00"); }
  }
  return (
    <ModalShell title={item ? "予定を編集" : "予定を登録"} eyebrow={item ? "EDIT SCHEDULE" : "NEW SCHEDULE"} onClose={onClose}>
      <form onSubmit={onSubmit} className="modal-form schedule-entry-form">
        <label className="field full schedule-entry-row"><span>ユーザー</span><select name="memberId" autoFocus defaultValue={item?.memberId ?? (editor.mode === "create" ? editor.memberId : members[0]?.id)}>{members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
        <div className="field full schedule-entry-row"><label htmlFor="schedule-start-date">開始</label><div className="schedule-date-time"><input id="schedule-start-date" aria-label="開始日" name="date" type="date" defaultValue={item?.date ?? (editor.mode === "create" ? editor.date : "")} required /><input aria-label="開始時刻" name="start" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} readOnly={timePreset !== "custom"} required /></div></div>
        <div className="field full schedule-entry-row"><label htmlFor="schedule-end-date">終了</label><div className="schedule-date-time"><input id="schedule-end-date" aria-label="終了日" name="endDate" type="date" defaultValue={item?.endDate ?? item?.date ?? (editor.mode === "create" ? editor.date : "")} required /><input aria-label="終了時刻" name="end" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} readOnly={timePreset !== "custom"} required /></div></div>
        <label className="field full schedule-entry-row"><span>時間帯</span><select name="timePreset" value={timePreset} onChange={(event) => changeTimePreset(event.target.value as NonNullable<ScheduleItem["timePreset"]>)}><option value="custom">時間を指定</option><option value="all-day">終日</option><option value="morning">午前（9:00–12:00）</option><option value="afternoon">午後（13:00–17:00）</option></select></label>
        <label className="field full schedule-entry-row"><span>件名</span><input name="title" placeholder="例：プロジェクト定例会" defaultValue={item?.title ?? ""} required /></label>
        <label className="field full schedule-entry-row"><span>場所</span><input name="location" placeholder="例：会議室、訪問先" defaultValue={item?.location ?? ""} /></label>
        <div className="full schedule-classification"><label className="field schedule-entry-row"><span>分類</span><select aria-label="予定種別" name="category" defaultValue={item?.category ?? categories[0]?.name}>{categories.map((category) => <option key={category.id}>{category.name}</option>)}</select></label><label className="check-field"><input name="private" type="checkbox" defaultChecked={item?.private ?? false} /><span>非公開</span></label></div>
        <label className="field full"><span>メモ</span><textarea name="memo" placeholder="持ち物、共有事項など" rows={5} defaultValue={item?.memo ?? ""} /></label>
        <footer>{onDelete && <button type="button" className="secondary-button danger-button" onClick={onDelete}>削除</button>}<span className="footer-spacer" /><button type="button" className="secondary-button" onClick={onClose}>キャンセル</button><button className="primary-button" type="submit">{item ? "変更を保存" : "予定を登録"}</button></footer>
      </form>
    </ModalShell>
  );
}

function MemberModal({ member, onClose, onSubmit }: { member: Member | null; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <ModalShell title={member ? "ユーザーを編集" : "ユーザーを追加"} eyebrow="USER MANAGEMENT" onClose={onClose}>
      <form onSubmit={onSubmit} className="modal-form">
        <label className="field full"><span>内部ユーザーID（自動採番）</span><input aria-label="内部ユーザーID" value={member?.id ?? "電気通信係：e001〜 ／ 試験室：t001〜"} readOnly /><small className="field-note">所属ごとの通し番号です。任意のIDには変更できません。</small></label>
        <label className="field full"><span>氏名</span><input name="name" autoFocus defaultValue={member?.name ?? ""} required /></label>
        <label className="field"><span>表示文字</span><input name="initials" maxLength={2} defaultValue={member?.initials ?? ""} placeholder="例：佐" /></label>
        <label className="field color-field"><span>表示色</span><input name="color" type="color" defaultValue={member?.color ?? "#268b7d"} /></label>
        <label className="field"><span>所属</span><select name="group" defaultValue={member?.group ?? "電気通信係"}>{groups.slice(1).map((groupName) => <option key={groupName}>{groupName}</option>)}</select></label>
        <label className="field"><span>内線</span><input name="extension" type="text" inputMode="tel" defaultValue={member?.extension ?? ""} /></label>
        <p className="modal-guidance full">所属を「試験室」にすると部屋として、「電気通信係」にすると一般ユーザーとして予定表へ追加されます。</p>
        {member && <p className="modal-guidance full">所属を変更すると新しい所属のIDを採番し、予定とアカウントも引き継ぎます。表示順の並べ替えだけではIDは変わりません。</p>}
        <footer><button type="button" className="secondary-button" onClick={onClose}>キャンセル</button><button className="primary-button" type="submit">{member ? "変更を保存" : "ユーザーを追加"}</button></footer>
      </form>
    </ModalShell>
  );
}

function CategoryModal({ category, onClose, onSubmit }: { category: ScheduleCategory | null; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <ModalShell title={category ? "予定種別を編集" : "予定種別を追加"} eyebrow="CATEGORY MANAGEMENT" onClose={onClose}>
      <form onSubmit={onSubmit} className="modal-form compact-form">
        <label className="field full"><span>予定種別名</span><input name="name" autoFocus defaultValue={category?.name ?? ""} placeholder="例：研修" required /></label>
        <label className="field color-field full"><span>表示色</span><input name="color" type="color" defaultValue={category?.color ?? "#5086bd"} /></label>
        <footer><button type="button" className="secondary-button" onClick={onClose}>キャンセル</button><button className="primary-button" type="submit">{category ? "変更を保存" : "予定種別を追加"}</button></footer>
      </form>
    </ModalShell>
  );
}
