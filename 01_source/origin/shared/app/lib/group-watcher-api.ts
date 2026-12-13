/**
 * 画面と共有APIの間で使用するデータ型、初期デモデータ、通信処理をまとめた層です。
 * 本番APIへ切り替える場合も、画面側はこの公開インターフェースを利用します。
 */

export type Member = {
  id: string;
  name: string;
  group: string;
  initials: string;
  color: string;
  extension: string;
  legacyId?: string;
};

export type ScheduleItem = {
  id: string;
  memberId: string;
  date: string;
  endDate?: string;
  start: string;
  end: string;
  timePreset?: "custom" | "all-day" | "morning" | "afternoon";
  title: string;
  location?: string;
  category: string;
  private?: boolean;
  memo?: string;
};

export type ScheduleCategory = {
  id: string;
  name: string;
  color: string;
};

export type Holiday = { date: string; name: string };
export type SchedulerHolidays = {
  items: Holiday[];
  count: number;
  years: Record<string, number>;
  updatedAt: string;
  revision: string;
};
export type HolidayImportPreview = {
  count: number;
  added: number;
  skipped: number;
  conflictCount: number;
  items: Holiday[];
  conflicts: Array<Holiday & { existingName: string }>;
  revision: string;
};

export type SharedState = {
  members: Member[];
  schedules: ScheduleItem[];
  categories: ScheduleCategory[];
};

export type SharedStateDelta = {
  scheduleUpserts: ScheduleItem[];
  scheduleDeleteIds: string[];
  members?: Member[];
  categories?: ScheduleCategory[];
};

export type AuditEntry = {
  id: number;
  actorId: string;
  actorName: string;
  actorLabel: string;
  portalUserId: string | null;
  action: string;
  summary: string;
  createdAt: string;
  canUndo: boolean;
};

export type AvailabilityPublishStatus = {
  pending: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  consecutiveFailures: number;
};

export type JsonDownloadKind = "backup" | "availability" | "holidays";
export type JsonDownloadInfo = {
  kind: JsonDownloadKind;
  filename: string;
  title: string;
  ready: boolean;
  bytes?: number;
  updatedAt?: string;
  fromDate?: string;
  rangeStart?: string;
  rangeEnd?: string;
  sourceVersion?: number;
  count?: number;
  revision?: string;
  error?: string;
};

export type AuthRole = "admin" | "user" | "room";
export type SessionRole = "admin" | "user";

export type AuthAccount = {
  id: number;
  username: string;
  memberId: string;
  role: AuthRole;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
};

export type AuthenticatedBootstrapResponse = {
  authenticated: true;
  state: SharedState;
  version: number;
  currentUserId: string;
  portalUserId: string;
  username: string;
  role: SessionRole;
  adminModePasswordConfigured: boolean;
  csrfToken: string;
  holidays: SchedulerHolidays;
  publicAvailabilityPageUrl: string;
  authAccounts: AuthAccount[];
  audit: AuditEntry[];
  availabilityPublish: AvailabilityPublishStatus;
};

export type BootstrapResponse = AuthenticatedBootstrapResponse;

export type ScheduleImportPreview = {
  count: number;
  added: number;
  skipped: number;
  items: Array<ScheduleItem & { memberName: string }>;
  version: number;
};

export const groups = ["すべてのグループ", "電気通信係", "試験室"] as const;

/**
 * API 接続の差し替え口です。
 * UIからPHP APIへの通信をこのオブジェクトへ集約します。
 */
// PHP APIの各操作を集約し、HTTPエラー時は状態コードと最新データを呼び出し元へ渡します。
export const groupWatcherApi = {
  async request<T>(action: string, options?: RequestInit): Promise<T> {
    const response = await fetch(`./api.php?action=${encodeURIComponent(action)}`, {
      credentials: "same-origin",
      ...options,
      headers: { ...(options?.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(options?.headers ?? {}) },
    });
    const responseText = await response.text();
    let payload: Record<string, unknown> = {};
    try {
      payload = responseText ? JSON.parse(responseText) as Record<string, unknown> : {};
    } catch {
      // WAFなどがHTMLで拒否した場合も、HTTP状態を失わず画面へ理由を返します。
      payload = {};
    }
    if (!response.ok) {
      const message = typeof payload.error === "string"
        ? payload.error
        : response.status === 403
          ? "サーバーのセキュリティ機能が保存要求を拒否しました"
          : `通信に失敗しました（HTTP ${response.status}）`;
      throw Object.assign(new Error(message), { status: response.status, payload });
    }
    if (!responseText || Object.keys(payload).length === 0) throw Object.assign(new Error("サーバー応答を確認できません"), { status: response.status, payload });
    return payload as T;
  },
  bootstrap() {
    return this.request<BootstrapResponse>("bootstrap");
  },
  downloadInfo(csrfToken: string) {
    return this.request<AuthenticatedBootstrapResponse & { files: JsonDownloadInfo[] }>("download-info", {
      method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: "{}",
    });
  },
  async downloadJson(kind: JsonDownloadKind, csrfToken: string) {
    const filenames = { backup: "scheduler-latest.json", availability: "public-availability.json", holidays: "public-holidays.json" };
    const filename = filenames[kind];
    const response = await fetch("./api.php?action=download-json", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify({ kind }),
    });
    if (!response.ok) {
      let payload: Record<string, unknown> = {};
      try { payload = await response.json() as Record<string, unknown>; } catch { /* HTMLの拒否応答もHTTP状態を保持 */ }
      throw Object.assign(new Error(typeof payload.error === "string" ? payload.error : `ダウンロードに失敗しました（HTTP ${response.status}）`), { status: response.status, payload });
    }
    if (!response.headers.get("Content-Disposition")?.includes(`filename="${filename}"`)) throw new Error("ダウンロード応答を確認できません");
    return { filename, blob: await response.blob() };
  },
  importHolidays(file: File, operation: "preview" | "apply", revision: string, csrfToken: string) {
    const body = new FormData();
    body.append("file", file);
    body.append("operation", operation);
    body.append("revision", revision);
    return this.request<AuthenticatedBootstrapResponse & { holidayImportResult: HolidayImportPreview }>("import-holidays", {
      method: "POST", headers: { "X-CSRF-Token": csrfToken }, body,
    });
  },
  importSchedules(file: File, operation: "preview" | "apply", version: number, csrfToken: string) {
    // ファイルとして送信し、巨大なJSON配列をWAFがフォーム項目として誤認するのを避けます。
    const body = new FormData();
    body.append("file", file);
    body.append("operation", operation);
    body.append("version", String(version));
    return this.request<AuthenticatedBootstrapResponse & { importResult: Omit<ScheduleImportPreview, "version"> }>("import-schedules", {
      method: "POST", headers: { "X-CSRF-Token": csrfToken }, body,
    });
  },
  enterAdminMode(password: string, csrfToken: string) {
    return this.request<AuthenticatedBootstrapResponse>("admin-mode-enter", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify({ password }) });
  },
  exitAdminMode(csrfToken: string) {
    return this.request<AuthenticatedBootstrapResponse>("admin-mode-exit", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: "{}" });
  },
  changeAdminPassword(currentPassword: string, newPassword: string, csrfToken: string) {
    return this.request<AuthenticatedBootstrapResponse>("admin-mode-password", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify({ currentPassword, newPassword }) });
  },
  save(state: SharedState, version: number, csrfToken: string, action: string, summary: string) {
    return this.request<AuthenticatedBootstrapResponse>("save", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify({ state, version, action, summary }) });
  },
  saveDelta(delta: SharedStateDelta, version: number, csrfToken: string, action: string, summary: string) {
    return this.request<AuthenticatedBootstrapResponse>("save-delta", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify({ delta, version, action, summary }) });
  },
  undo(auditId: number, version: number, csrfToken: string) {
    return this.request<AuthenticatedBootstrapResponse>("undo", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify({ auditId, version }) });
  },
  saveMemberAccount(input: { operation: "create" | "save" | "delete"; version: number; member: Member; username: string; role: AuthRole }, csrfToken: string) {
    return this.request<AuthenticatedBootstrapResponse>("member-account", { method: "POST", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify(input) });
  },
};
