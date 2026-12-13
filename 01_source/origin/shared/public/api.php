<?php
declare(strict_types=1);

require_once __DIR__ . '/runtime-config.php';
kptc_load_runtime_config('internal');
require_once __DIR__ . '/availability-publisher.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/portal-access.php';
require_once __DIR__ . '/schedule-import.php';
require_once __DIR__ . '/member-id-scheme.php';
require_once __DIR__ . '/scheduler-holidays.php';
require_once __DIR__ . '/audit-log.php';
require_once __DIR__ . '/admin-download.php';

/*
 * 内部Linuxサーバー上で動作する共有APIです。
 * PHPセッションで利用者を識別し、SQLiteへ予定・ユーザー・予定種別・操作履歴を保存します。
 */

// API応答をJSONに統一し、共有データをブラウザや中継キャッシュへ残さないようにします。
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
kptc_portal_start_session();
if (!kptc_portal_session_is_authorized()) kptc_portal_forbidden(true);

function respond(array $payload, int $status = 200): never {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function body(): array {
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 2 * 1024 * 1024) respond(['error'=>'送信データが大きすぎます'], 413);
    try {
        $decoded = json_decode(file_get_contents('php://input') ?: '{}', true, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        respond(['error'=>'JSONの形式が不正です'], 400);
    }
    return is_array($decoded) ? $decoded : [];
}

function initial_state(): array {
    // DBを初めて作成したときだけ使用する、画面確認用の初期データです。
    return [
        'members' => [
            ['id'=>'m1','name'=>'佐藤 美咲','group'=>'電気通信係','initials'=>'佐','color'=>'#e96f51','extension'=>'03-1234-5678'],
            ['id'=>'m2','name'=>'鈴木 健太','group'=>'電気通信係','initials'=>'鈴','color'=>'#3c82c8','extension'=>'03-1234-5681'],
            ['id'=>'m3','name'=>'高橋 直子','group'=>'電気通信係','initials'=>'高','color'=>'#8a67c8','extension'=>'03-1234-5686'],
            ['id'=>'m4','name'=>'田中 悠真','group'=>'電気通信係','initials'=>'田','color'=>'#268b7d','extension'=>'03-1234-5688'],
            ['id'=>'m5','name'=>'伊藤 由紀','group'=>'電気通信係','initials'=>'伊','color'=>'#d18b2f','extension'=>'03-1234-5692'],
            ['id'=>'m6','name'=>'電波暗室','group'=>'試験室','initials'=>'電波','color'=>'#536f91','extension'=>'03-1234-5701'],
            ['id'=>'m7','name'=>'電材室','group'=>'試験室','initials'=>'電材','color'=>'#417e72','extension'=>'03-1234-5702'],
            ['id'=>'m8','name'=>'電子情報研究室','group'=>'試験室','initials'=>'電子','color'=>'#765f9a','extension'=>'03-1234-5703'],
        ],
        'categories' => [
            ['id'=>'cat-vacation','name'=>'休暇','color'=>'#9a83c8'],
            ['id'=>'cat-maintenance','name'=>'機器点検','color'=>'#687783'],
            ['id'=>'cat-equipment-use','name'=>'機器利用','color'=>'#209885'],
            ['id'=>'cat-waiting','name'=>'キャンセル待ち','color'=>'#d09839'],
            ['id'=>'cat-internal-meeting','name'=>'所内会議','color'=>'#5086bd'],
            ['id'=>'cat-outside','name'=>'出張・外出','color'=>'#e87556'],
            ['id'=>'cat-other','name'=>'その他','color'=>'#718096'],
        ],
        'schedules' => [
            ['id'=>'s1','memberId'=>'m1','date'=>'2026-07-20','endDate'=>'2026-07-20','start'=>'09:30','end'=>'10:30','title'=>'営業定例','category'=>'所内会議','memo'=>'週次の案件レビュー'],
            ['id'=>'s2','memberId'=>'m1','date'=>'2026-07-21','endDate'=>'2026-07-21','start'=>'13:00','end'=>'15:00','title'=>'山田商事 訪問','category'=>'出張・外出'],
            ['id'=>'s3','memberId'=>'m1','date'=>'2026-07-23','endDate'=>'2026-07-23','start'=>'11:00','end'=>'12:00','title'=>'提案書レビュー','category'=>'その他'],
            ['id'=>'s4','memberId'=>'m2','date'=>'2026-07-20','endDate'=>'2026-07-20','start'=>'10:00','end'=>'11:00','title'=>'新規案件MTG','category'=>'所内会議'],
            ['id'=>'s5','memberId'=>'m2','date'=>'2026-07-22','endDate'=>'2026-07-22','start'=>'14:30','end'=>'16:30','title'=>'江東物流 訪問','category'=>'出張・外出','memo'=>'見積書を持参'],
            ['id'=>'s6','memberId'=>'m2','date'=>'2026-07-24','endDate'=>'2026-07-24','start'=>'09:00','end'=>'11:30','title'=>'月次レポート','category'=>'その他'],
            ['id'=>'s7','memberId'=>'m3','date'=>'2026-07-20','endDate'=>'2026-07-20','start'=>'13:00','end'=>'14:00','title'=>'開発スプリント計画','category'=>'所内会議'],
            ['id'=>'s8','memberId'=>'m3','date'=>'2026-07-21','endDate'=>'2026-07-21','start'=>'10:00','end'=>'12:00','title'=>'API設計','category'=>'その他','memo'=>'認証方式を確定'],
            ['id'=>'s9','memberId'=>'m3','date'=>'2026-07-23','endDate'=>'2026-07-23','start'=>'15:00','end'=>'16:00','title'=>'リリース判定','category'=>'所内会議','private'=>true],
            ['id'=>'s10','memberId'=>'m4','date'=>'2026-07-21','endDate'=>'2026-07-21','start'=>'09:30','end'=>'11:30','title'=>'画面実装','category'=>'その他'],
            ['id'=>'s11','memberId'=>'m4','date'=>'2026-07-22','endDate'=>'2026-07-22','start'=>'13:30','end'=>'14:30','title'=>'コードレビュー','category'=>'所内会議'],
            ['id'=>'s12','memberId'=>'m4','date'=>'2026-07-24','endDate'=>'2026-07-24','start'=>'10:00','end'=>'12:00','title'=>'データ移行検証','category'=>'その他'],
            ['id'=>'s13','memberId'=>'m5','date'=>'2026-07-21','endDate'=>'2026-07-21','start'=>'09:00','end'=>'18:00','title'=>'有給休暇','category'=>'休暇','private'=>true],
            ['id'=>'s14','memberId'=>'m5','date'=>'2026-07-23','endDate'=>'2026-07-23','start'=>'10:00','end'=>'11:00','title'=>'採用面談','category'=>'所内会議'],
        ],
    ];
}

function room_demo_schedules(): array {
    // 試験室の空き状況表示を確認するための予約・メンテナンス例です。
    return [
        ['id'=>'room-demo-m6-july','memberId'=>'m6','date'=>'2026-07-01','endDate'=>'2026-07-01','start'=>'00:00','end'=>'23:59','timePreset'=>'all-day','title'=>'電波暗室 予約済み','category'=>'機器利用'],
        ['id'=>'room-demo-m7-1','memberId'=>'m7','date'=>'2026-07-27','start'=>'09:00','end'=>'12:00','timePreset'=>'morning','title'=>'材料評価','category'=>'機器利用'],
        ['id'=>'room-demo-m7-2','memberId'=>'m7','date'=>'2026-07-28','start'=>'13:00','end'=>'17:00','timePreset'=>'afternoon','title'=>'耐久試験','category'=>'機器利用'],
        ['id'=>'room-demo-m7-3','memberId'=>'m7','date'=>'2026-07-29','start'=>'09:00','end'=>'17:00','title'=>'終日試験','category'=>'機器利用'],
        ['id'=>'room-demo-m7-4','memberId'=>'m7','date'=>'2026-07-30','start'=>'09:00','end'=>'17:00','title'=>'設備点検','category'=>'機器点検'],
        ['id'=>'room-demo-m7-5','memberId'=>'m7','date'=>'2026-08-05','start'=>'09:00','end'=>'12:00','timePreset'=>'morning','title'=>'部材試験','category'=>'機器利用'],
        ['id'=>'room-demo-m7-6','memberId'=>'m7','date'=>'2026-08-12','start'=>'09:00','end'=>'17:00','title'=>'定期メンテナンス','category'=>'機器点検'],
        ['id'=>'room-demo-m8-1','memberId'=>'m8','date'=>'2026-07-27','start'=>'13:00','end'=>'17:00','timePreset'=>'afternoon','title'=>'通信評価','category'=>'機器利用'],
        ['id'=>'room-demo-m8-2','memberId'=>'m8','date'=>'2026-08-03','start'=>'09:00','end'=>'17:00','title'=>'情報機器試験','category'=>'機器利用'],
        ['id'=>'room-demo-m8-3','memberId'=>'m8','date'=>'2026-08-18','start'=>'09:00','end'=>'17:00','title'=>'設備校正','category'=>'機器点検'],
        ['id'=>'room-demo-m8-4','memberId'=>'m8','date'=>'2026-09-07','start'=>'09:00','end'=>'12:00','timePreset'=>'morning','title'=>'EMC事前評価','category'=>'機器利用'],
        ['id'=>'room-demo-m8-5','memberId'=>'m8','date'=>'2026-09-15','start'=>'13:00','end'=>'17:00','timePreset'=>'afternoon','title'=>'電子情報評価','category'=>'機器利用'],
    ];
}

function standard_categories(): array {
    // 運用で使用する予定種別を、画面と同じ順序・配色で返します。
    return [
        ['id'=>'cat-vacation','name'=>'休暇','color'=>'#9a83c8'],
        ['id'=>'cat-maintenance','name'=>'機器点検','color'=>'#687783'],
        ['id'=>'cat-equipment-use','name'=>'機器利用','color'=>'#209885'],
        ['id'=>'cat-waiting','name'=>'キャンセル待ち','color'=>'#d09839'],
        ['id'=>'cat-internal-meeting','name'=>'所内会議','color'=>'#5086bd'],
        ['id'=>'cat-outside','name'=>'出張・外出','color'=>'#e87556'],
        ['id'=>'cat-other','name'=>'その他','color'=>'#718096'],
    ];
}

function uses_legacy_organization_categories(array $state): bool {
    // 移行後に追加された独自予定種別は保護し、旧形式の履歴だけを再変換します。
    foreach ($state['members'] ?? [] as $member) {
        if (isset($member['phone']) || isset($member['email'])) return true;
        if (!in_array(($member['group'] ?? ''), ['電気通信係', '試験室'], true)) return true;
    }
    foreach ($state['schedules'] ?? [] as $schedule) {
        if (in_array(($schedule['category'] ?? ''), ['会議', '訪問', '作業'], true)) return true;
    }
    return false;
}

function migrate_organization_categories(array $state): array {
    // 既存の利用者・予定を保持したまま、所属、内線、予定種別を新しい体系へ変換します。
    $roomMemberIds = [];
    if (isset($state['members']) && is_array($state['members'])) {
        foreach ($state['members'] as $member) {
            if (($member['group'] ?? '') === '試験室') $roomMemberIds[(string)($member['id'] ?? '')] = true;
        }
        foreach ($state['members'] as &$member) {
            $member['group'] = ($member['group'] ?? '') === '試験室' ? '試験室' : '電気通信係';
            $member['extension'] = (string)($member['extension'] ?? $member['phone'] ?? '');
            unset($member['phone'], $member['email']);
        }
        unset($member);
    }

    $state['categories'] = standard_categories();
    $allowed = array_fill_keys(array_column($state['categories'], 'name'), true);
    if (isset($state['schedules']) && is_array($state['schedules'])) {
        foreach ($state['schedules'] as &$schedule) {
            $category = (string)($schedule['category'] ?? 'その他');
            if (isset($allowed[$category])) continue;
            $isRoom = isset($roomMemberIds[(string)($schedule['memberId'] ?? '')]);
            if ($category === '会議') $schedule['category'] = $isRoom ? '機器利用' : '所内会議';
            elseif ($category === '作業') $schedule['category'] = $isRoom ? '機器点検' : 'その他';
            elseif ($category === '訪問') $schedule['category'] = '出張・外出';
            elseif ($category === '休暇') $schedule['category'] = '休暇';
            else $schedule['category'] = 'その他';
        }
        unset($schedule);
    }
    return $state;
}

function strip_schedule_automation_fields(array $state): array {
    // 廃止した繰り返し・リマインダー設定だけを除き、予定本体と複数日の期間は保持します。
    if (isset($state['schedules']) && is_array($state['schedules'])) {
        foreach ($state['schedules'] as &$schedule) unset($schedule['repeat'], $schedule['repeatUntil'], $schedule['reminderMinutes']);
        unset($schedule);
    }
    return $state;
}

function mark_availability_publish_pending(PDO $pdo): void {
    // 内部DBの更新と同じ取引で未送信印を付け、Calendarへの連携失敗を再試行できるようにします。
    $pdo->prepare("INSERT OR REPLACE INTO app_meta(key,value) VALUES('public_availability_pending','1')")->execute();
}

function set_meta(PDO $pdo, string $key, string $value): void {
    $pdo->prepare('INSERT OR REPLACE INTO app_meta(key,value) VALUES(?,?)')->execute([$key, $value]);
}

function get_meta(PDO $pdo, string $key): ?string {
    $statement = $pdo->prepare('SELECT value FROM app_meta WHERE key=?');
    $statement->execute([$key]);
    $value = $statement->fetchColumn();
    return $value === false ? null : (string)$value;
}

function attempt_availability_publish(PDO $pdo, array $state, int $sourceVersion): bool {
    // 公開情報の連携失敗は予定保存を巻き戻さず、内部DBに再送待ちとして記録します。
    set_meta($pdo, 'public_availability_last_attempt_at', date(DATE_ATOM));
    set_meta($pdo, 'public_availability_source_version', (string)$sourceVersion);
    try {
        $published = kptc_publish_availability($state, $sourceVersion);
        set_meta($pdo, 'public_availability_pending', '0');
        set_meta($pdo, 'public_availability_updated_at', (string)$published['updatedAt']);
        set_meta($pdo, 'public_availability_last_success_at', date(DATE_ATOM));
        set_meta($pdo, 'public_availability_last_error', '');
        set_meta($pdo, 'public_availability_consecutive_failures', '0');
        return true;
    } catch (Throwable $error) {
        mark_availability_publish_pending($pdo);
        $failureCount = (int)(get_meta($pdo, 'public_availability_consecutive_failures') ?? '0') + 1;
        set_meta($pdo, 'public_availability_consecutive_failures', (string)$failureCount);
        set_meta($pdo, 'public_availability_last_error', substr($error->getMessage(), 0, 500));
        error_log('Public availability publish failed: ' . $error->getMessage());
        return false;
    }
}

function db(): PDO {
    // Web公開フォルダの外側へSQLiteを置き、WALモードで同時アクセスを扱います。
    static $pdo;
    if ($pdo instanceof PDO) return $pdo;
    $configuredPath = trim((string)(getenv('KPTC_INTERNAL_SCHEDULER_DB') ?: ''));
    $databasePath = $configuredPath !== '' ? $configuredPath : dirname(__DIR__, 2) . '/GW/group-watcher.sqlite';
    $dataDir = dirname($databasePath);
    if (!is_dir($dataDir)) mkdir($dataDir, 0700, true);
    $pdo = new PDO('sqlite:' . $databasePath);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->exec('PRAGMA journal_mode=WAL');
    $pdo->exec('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, action TEXT NOT NULL, summary TEXT NOT NULL, before_json TEXT, after_json TEXT, created_at TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    kptc_audit_initialize($pdo);
    kptc_auth_create_tables($pdo);
    $count = (int)$pdo->query('SELECT COUNT(*) FROM app_state')->fetchColumn();
    if ($count === 0) {
        // アプリ状態は1行にまとめ、version列を楽観ロックへ利用します。
        $stmt = $pdo->prepare('INSERT INTO app_state(id,payload,version,updated_at) VALUES(1,?,1,?)');
        $stmt->execute([json_encode(initial_state(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), date(DATE_ATOM)]);
    }
    $seeded = $pdo->query("SELECT value FROM app_meta WHERE key='room_demo_v1'")->fetchColumn();
    if ($seeded === false) {
        // 既存利用者へも試験室デモ予定を一度だけ追加します。
        $row = $pdo->query('SELECT payload,version FROM app_state WHERE id=1')->fetch(PDO::FETCH_ASSOC);
        $state = json_decode($row['payload'], true);
        $known = array_column($state['schedules'] ?? [], 'id');
        foreach (room_demo_schedules() as $schedule) {
            if (!in_array($schedule['id'], $known, true)) $state['schedules'][] = $schedule;
        }
        $stmt = $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1');
        $stmt->execute([json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), (int)$row['version'] + 1, date(DATE_ATOM)]);
        $pdo->prepare("INSERT INTO app_meta(key,value) VALUES('room_demo_v1','1')")->execute();
    }
    $trimmed = $pdo->query("SELECT value FROM app_meta WHERE key='remove_presence_fields_v2'")->fetchColumn();
    if ($trimmed === false) {
        // 廃止した在席・行き先・メッセージのデータを既存DBから一度だけ除去します。
        $row = $pdo->query('SELECT payload,version FROM app_state WHERE id=1')->fetch(PDO::FETCH_ASSOC);
        $state = json_decode($row['payload'], true);
        unset($state['messages']);
        if (isset($state['members']) && is_array($state['members'])) {
            foreach ($state['members'] as &$member) {
                unset($member['presence'], $member['destination'], $member['returnAt']);
            }
            unset($member);
        }
        $stmt = $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1');
        $stmt->execute([json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), (int)$row['version'] + 1, date(DATE_ATOM)]);
        $pdo->prepare("INSERT INTO app_meta(key,value) VALUES('remove_presence_fields_v2','1')")->execute();
    }
    $organizationMigrated = $pdo->query("SELECT value FROM app_meta WHERE key='organization_categories_extension_v1'")->fetchColumn();
    if ($organizationMigrated === false) {
        // 保存済みの件数や予定内容は変えず、今回変更した分類と連絡先項目だけを一度移行します。
        $row = $pdo->query('SELECT payload,version FROM app_state WHERE id=1')->fetch(PDO::FETCH_ASSOC);
        $state = migrate_organization_categories(json_decode($row['payload'], true));
        $stmt = $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1');
        $stmt->execute([json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), (int)$row['version'] + 1, date(DATE_ATOM)]);
        $pdo->prepare("INSERT INTO app_meta(key,value) VALUES('organization_categories_extension_v1','1')")->execute();
    }
    $automationRemoved = $pdo->query("SELECT value FROM app_meta WHERE key='remove_repeat_reminder_v1'")->fetchColumn();
    if ($automationRemoved === false) {
        // 既存予定を消さず、廃止した繰り返し・リマインダーの設定項目だけを一度除去します。
        $row = $pdo->query('SELECT payload,version FROM app_state WHERE id=1')->fetch(PDO::FETCH_ASSOC);
        $state = json_decode($row['payload'], true);
        $cleaned = strip_schedule_automation_fields($state);
        if ($cleaned !== $state) {
            $stmt = $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1');
            $stmt->execute([json_encode($cleaned, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), (int)$row['version'] + 1, date(DATE_ATOM)]);
            mark_availability_publish_pending($pdo);
        }
        $pdo->prepare("INSERT INTO app_meta(key,value) VALUES('remove_repeat_reminder_v1','1')")->execute();
    }
    kptc_member_id_migration($pdo);
    $jsonPublished = $pdo->query("SELECT value FROM app_meta WHERE key='public_availability_json_v1'")->fetchColumn();
    $publishPending = $pdo->query("SELECT value FROM app_meta WHERE key='public_availability_pending'")->fetchColumn();
    $publishedRangeStart = $pdo->query("SELECT value FROM app_meta WHERE key='public_availability_range_start'")->fetchColumn();
    $currentRangeStart = (new DateTimeImmutable('first day of this month', new DateTimeZone('Asia/Tokyo')))->format('Y-m-d');
    if ($jsonPublished === false || $publishPending === '1' || $publishedRangeStart !== $currentRangeStart || !is_file(kptc_availability_json_path())) {
        // 初回、未送信、月替わりのいずれかで、公開用の3か月分JSONを上書き生成します。
        $row = $pdo->query('SELECT payload,version FROM app_state WHERE id=1')->fetch(PDO::FETCH_ASSOC);
        $state = json_decode($row['payload'], true);
        if (attempt_availability_publish($pdo, $state, (int)$row['version'])) {
            $meta = $pdo->prepare('INSERT OR REPLACE INTO app_meta(key,value) VALUES(?,?)');
            $meta->execute(['public_availability_json_v1', '1']);
            $meta->execute(['public_availability_range_start', $currentRangeStart]);
        }
    }
    return $pdo;
}

function current_record(PDO $pdo): array {
    $row = $pdo->query('SELECT payload,version FROM app_state WHERE id=1')->fetch(PDO::FETCH_ASSOC);
    return ['state'=>json_decode($row['payload'], true), 'version'=>(int)$row['version']];
}

function audit_list(PDO $pdo): array {
    $rows = $pdo->query('SELECT id,actor_id,actor_name,portal_user_id,action,summary,created_at,undone,before_json FROM audit_logs ORDER BY id DESC LIMIT 50')->fetchAll(PDO::FETCH_ASSOC);
    $historySeen = false;
    // 取り消し可能なのは、履歴上で最後に行われたデータ変更だけです。
    return array_map(function($row) use (&$historySeen) {
        $canUndo = false;
        if (in_array($row['action'], ['ID体系移行','所属ID変更'], true)) $historySeen = true;
        if (!$historySeen && $row['before_json'] !== null) {
            $historySeen = true;
            $canUndo = (int)$row['undone'] === 0 && $row['action'] !== '取り消し';
        }
        return [
            'id'=>(int)$row['id'], 'actorId'=>$row['actor_id'], 'actorName'=>$row['actor_name'],
            'actorLabel'=>kptc_audit_actor_label($row), 'portalUserId'=>$row['portal_user_id'],
            'action'=>$row['action'], 'summary'=>$row['summary'], 'createdAt'=>$row['created_at'], 'canUndo'=>$canUndo,
        ];
    }, $rows);
}

function csrf(): string {
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
    return $_SESSION['csrf'];
}

function require_post(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') respond(['error'=>'POSTで送信してください'], 405);
}

function require_auth_user(): array {
    // 更新系APIはログイン済みセッションとCSRFトークンの両方を要求します。
    $user = kptc_auth_active_session_user(db());
    if ($user === null) {
        $_SESSION = [];
        respond(['error'=>'ログインが必要です'], 401);
    }
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if ($token === '' || !hash_equals(csrf(), $token)) respond(['error'=>'セッションを確認できません'], 403);
    return $user;
}

function require_admin(): array {
    $user = require_auth_user();
    if (($user['role'] ?? '') !== 'admin') respond(['error'=>'管理者権限が必要です'], 403);
    return $user;
}

function require_schedule_editor(): array {
    $user = require_auth_user();
    if (!in_array((string)($user['role'] ?? ''), ['admin', 'user'], true)) respond(['error'=>'このアカウントは閲覧専用です'], 403);
    return $user;
}

function member_name(array $state, string $memberId): string {
    foreach ($state['members'] ?? [] as $member) if (($member['id'] ?? '') === $memberId) return (string)$member['name'];
    return '削除済みユーザー';
}

function public_availability_page_url(): string {
    // 配置先が変わっても再ビルドせず、内部サーバー設定だけで外部公開URLを切り替えられます。
    $url = trim((string)(getenv('KPTC_PUBLIC_AVAILABILITY_PAGE_URL') ?: ''));
    if ($url === '') return '';
    $scheme = strtolower((string)(parse_url($url, PHP_URL_SCHEME) ?: ''));
    return filter_var($url, FILTER_VALIDATE_URL) !== false && in_array($scheme, ['https', 'http'], true) ? $url : '';
}

function bootstrap_payload(PDO $pdo): array {
    $record = current_record($pdo);
    try { $holidays = kptc_holidays_load(); }
    catch (Throwable $error) {
        error_log('Scheduler holiday data could not be loaded');
        respond(['error'=>'祝日データを読み込めません。管理者へお問い合わせください'], 503);
    }
    $user = kptc_auth_active_session_user($pdo);
    if ($user === null) {
        kptc_auth_reset_session_preserving_portal();
        $user = kptc_auth_start_general_session($pdo, $record['state']);
    }
    $memberId = (string)$user['member_id'];
    if (member_name($record['state'], $memberId) === '削除済みユーザー') {
        kptc_auth_reset_session_preserving_portal();
        $user = kptc_auth_start_general_session($pdo, $record['state']);
        $memberId = (string)$user['member_id'];
    }
    return $record + [
        'authenticated'=>true,
        'currentUserId'=>$memberId,
        'username'=>(string)$user['username'],
        'portalUserId'=>(string)($_SESSION['portal_user_id'] ?? ''),
        'role'=>(string)$user['role'],
        'adminModePasswordConfigured'=>kptc_auth_admin_password_configured($pdo),
        'csrfToken'=>csrf(),
        'holidays'=>$holidays,
        'publicAvailabilityPageUrl'=>public_availability_page_url(),
        'authAccounts'=>$user['role'] === 'admin' ? kptc_auth_account_list($pdo) : [],
        'audit'=>$user['role'] === 'admin' ? audit_list($pdo) : [],
        'availabilityPublish'=>kptc_availability_delivery_status((int)$record['version'], get_meta($pdo, 'public_availability_pending') === '1'),
    ];
}

$pdo = db();
$action = $_GET['action'] ?? 'bootstrap';

// 初期データ取得時に一般モードのセッションを自動開始します。
if ($action === 'bootstrap') respond(bootstrap_payload($pdo));

if ($action === 'download-info' || $action === 'download-json') {
    require_post();
    $admin = require_admin();
    if ($action === 'download-info') respond(bootstrap_payload($pdo) + ['files'=>kptc_download_info()]);
    $input = body();
    $kind = $input['kind'] ?? null;
    if (!is_string($kind) || !array_key_exists($kind,kptc_download_definitions())) respond(['error'=>'ダウンロードの種類が不正です'],422);
    try {
        $prepared = kptc_prepare_download($kind);
    } catch (Throwable $error) {
        respond(['error'=>'ファイルが未作成・読込不可・形式不正、または容量上限超過です。管理者がサーバーの生成状況を確認してください'],503);
    }
    $record = current_record($pdo);
    kptc_audit_record($pdo,(string)$admin['member_id'],member_name($record['state'],(string)$admin['member_id']),'JSONダウンロード',$prepared['metadata']['title'].'のダウンロード',null,null);
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="'.$prepared['metadata']['filename'].'"');
    header('Cache-Control: no-store, private');
    header('X-Content-Type-Options: nosniff');
    header('Content-Length: '.strlen($prepared['contents']));
    echo $prepared['contents'];
    exit;
}

if ($action === 'admin-mode-enter') {
    require_post();
    require_auth_user();
    $input = body();
    if (!kptc_auth_admin_password_configured($pdo)) respond(['error'=>'管理者パスワードが未設定です。サーバー管理者へお問い合わせください'], 503);
    $lockedUntil = (int)($_SESSION['admin_mode_locked_until'] ?? 0);
    if ($lockedUntil > time()) respond(['error'=>'確認に複数回失敗したため、しばらく待ってからお試しください'], 429);
    if (!kptc_auth_verify_admin_password($pdo, (string)($input['password'] ?? ''))) {
        $attempts = (int)($_SESSION['admin_mode_failed_attempts'] ?? 0) + 1;
        $_SESSION['admin_mode_failed_attempts'] = $attempts;
        if ($attempts >= 5) {
            $_SESSION['admin_mode_locked_until'] = time() + 60;
            $_SESSION['admin_mode_failed_attempts'] = 0;
        }
        respond(['error'=>'管理者パスワードが正しくありません'], 401);
    }
    session_regenerate_id(true);
    $_SESSION['admin_mode'] = true;
    $_SESSION['last_activity_at'] = time();
    unset($_SESSION['admin_mode_failed_attempts'], $_SESSION['admin_mode_locked_until']);
    $_SESSION['csrf'] = bin2hex(random_bytes(24));
    respond(bootstrap_payload($pdo));
}

if ($action === 'admin-mode-exit') {
    require_post();
    require_auth_user();
    unset($_SESSION['admin_mode']);
    $_SESSION['csrf'] = bin2hex(random_bytes(24));
    respond(bootstrap_payload($pdo));
}

if ($action === 'admin-mode-password') {
    require_post();
    $admin = require_admin();
    $input = body();
    $currentPassword = (string)($input['currentPassword'] ?? '');
    $newPassword = (string)($input['newPassword'] ?? '');
    if (!kptc_auth_verify_admin_password($pdo, $currentPassword)) respond(['error'=>'現在の管理者パスワードが正しくありません'], 401);
    try {
        kptc_auth_set_admin_password($pdo, $newPassword);
    } catch (InvalidArgumentException $error) {
        respond(['error'=>$error->getMessage()], 422);
    }
    $record = current_record($pdo);
    $actorName = member_name($record['state'], (string)$admin['member_id']);
    kptc_audit_record($pdo,(string)$admin['member_id'],$actorName,'管理者設定','管理者パスワードを変更',null,null);
    respond(bootstrap_payload($pdo));
}

if ($action === 'member-account') {
    // ユーザー情報とログイン情報を同じ取引で保存し、管理画面を一体化します。
    require_post();
    $admin = require_admin();
    $input = body();
    $operation = (string)($input['operation'] ?? 'save');
    $expectedVersion = (int)($input['version'] ?? 0);
    $memberInput = $input['member'] ?? null;
    if (!is_array($memberInput)) respond(['error'=>'ユーザー情報が不正です'], 422);
    $memberId = trim((string)($memberInput['id'] ?? ''));
    $username = kptc_auth_normalize_username((string)($input['username'] ?? ''));
    $role = (string)($input['role'] ?? 'user');
    try {
        if (!in_array($operation,['create','save','delete'],true)) throw new InvalidArgumentException('操作が不正です');
        if ($operation!=='create' && !preg_match('/^[et][0-9]{3}$/D', $memberId)) throw new InvalidArgumentException('ユーザーIDが不正です');
        if (!in_array($role, ['admin', 'user', 'room'], true)) throw new InvalidArgumentException('権限を選択してください');
        $pdo->beginTransaction();
        $record = current_record($pdo);
        if ($record['version'] !== $expectedVersion) {
            $pdo->rollBack();
            respond(bootstrap_payload($pdo) + ['error'=>'別の利用者による更新がありました'], 409);
        }
        $state = $record['state'];
        if ($operation==='create') {
            if ($memberId!=='') throw new InvalidArgumentException('新規ユーザーのIDは自動採番します');
            $memberId=kptc_next_member_id($pdo,$state,(string)($memberInput['group']??''));
        }
        $memberIndex = null;
        foreach ($state['members'] as $index => $member) if (($member['id'] ?? '') === $memberId) { $memberIndex = $index; break; }
        if ($operation!=='create' && $memberIndex===null) throw new InvalidArgumentException('対象のユーザーが見つかりません');
        $accountStatement = $pdo->prepare('SELECT id,username,member_id,role,enabled FROM auth_users WHERE member_id=?');
        $accountStatement->execute([$memberId]);
        $account = $accountStatement->fetch(PDO::FETCH_ASSOC);
        $actorName = member_name($state, (string)$admin['member_id']);
        $before = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $now = date(DATE_ATOM);
        $sessionRevision = null;

        if ($operation === 'delete') {
            if ($memberIndex === null) throw new InvalidArgumentException('削除するユーザーが見つかりません');
            if ($memberId === (string)$admin['member_id']) throw new InvalidArgumentException('操作記録に使用中のユーザーは削除できません');
            array_splice($state['members'], $memberIndex, 1);
            $state['schedules'] = array_values(array_filter($state['schedules'], static fn(array $schedule): bool => ($schedule['memberId'] ?? '') !== $memberId));
            if (is_array($account)) $pdo->prepare('DELETE FROM auth_users WHERE id=?')->execute([(int)$account['id']]);
            $summary = member_name($record['state'], $memberId) . 'を削除';
            $actionName = 'ユーザー削除';
        } else {
            $name = trim((string)($memberInput['name'] ?? ''));
            $group = (string)($memberInput['group'] ?? '');
            $initials = trim((string)($memberInput['initials'] ?? ''));
            $color = (string)($memberInput['color'] ?? '');
            $extension = trim((string)($memberInput['extension'] ?? ''));
            if ($name === '' || mb_strlen($name) > 100) throw new InvalidArgumentException('氏名を入力してください');
            if (!in_array($group, ['電気通信係', '試験室'], true)) throw new InvalidArgumentException('所属が不正です');
            if (!preg_match('/^#[0-9a-fA-F]{6}$/', $color)) throw new InvalidArgumentException('表示色が不正です');
            $previousMember=$memberIndex===null?null:$state['members'][$memberIndex];
            $previousId=$memberId;
            $moved=$previousMember!==null && $previousMember['group']!==$group;
            if ($moved) {
                if (in_array((string)($previousMember['legacyId']??$previousId),kptc_public_room_keys(),true)) throw new InvalidArgumentException('公開対象試験室の所属は変更できません');
                $memberId=kptc_next_member_id($pdo,$state,$group);
                foreach ($state['schedules'] as &$schedule) if (($schedule['memberId']??'')===$previousId) $schedule['memberId']=$memberId;
                unset($schedule);
                $pdo->prepare('UPDATE auth_users SET member_id=? WHERE member_id=?')->execute([$memberId,$previousId]);
            }
            $member = ['id'=>$memberId, 'name'=>$name, 'group'=>$group, 'initials'=>mb_substr($initials !== '' ? $initials : $name, 0, 2), 'color'=>$color, 'extension'=>mb_substr($extension, 0, 100)];
            if (isset($previousMember['legacyId'])) $member['legacyId']=$previousMember['legacyId'];
            if ($memberIndex === null) $state['members'][] = $member; else $state['members'][$memberIndex] = $member;

            $withoutLogin = $role === 'room' && $username === '';
            if ($withoutLogin) {
                if (is_array($account)) {
                    if ((int)$account['id'] === (int)$admin['id']) throw new InvalidArgumentException('操作記録に使用中のアカウントは削除できません');
                    $pdo->prepare('DELETE FROM auth_users WHERE id=?')->execute([(int)$account['id']]);
                }
            } else {
                kptc_auth_validate_username($username);
                if (is_array($account) && $account['role'] === 'admin' && $role !== 'admin' && kptc_auth_enabled_admin_count($pdo) <= 1) throw new InvalidArgumentException('最後の管理者を変更できません');
                if (is_array($account)) {
                    $statement = $pdo->prepare('UPDATE auth_users SET username=?,role=?,auth_revision=auth_revision+1,updated_at=? WHERE id=?');
                    $statement->execute([$username,$role,$now,(int)$account['id']]);
                    if ((int)$account['id'] === (int)$admin['id']) {
                        $revision = $pdo->prepare('SELECT auth_revision FROM auth_users WHERE id=?');
                        $revision->execute([(int)$account['id']]);
                        $sessionRevision = (int)$revision->fetchColumn();
                    }
                } else {
                    $statement = $pdo->prepare('INSERT INTO auth_users(username,member_id,password_hash,role,enabled,auth_revision,created_at,updated_at) VALUES(?,?,?,?,1,1,?,?)');
                    $statement->execute([$username,$memberId,kptc_auth_placeholder_hash(),$role,$now,$now]);
                }
            }
            $summary = $name . ($memberIndex === null ? 'を追加' : 'を更新');
            $actionName = $memberIndex === null ? 'ユーザー追加' : 'ユーザー編集';
            if ($moved) { $summary=$name.'の所属と内部IDを変更（'.$previousId.' → '.$memberId.'）';$actionName='所属ID変更'; }
        }

        $after = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $nextVersion = $record['version'] + 1;
        $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1')->execute([$after,$nextVersion,$now]);
        kptc_audit_record($pdo,(string)$admin['member_id'],$actorName,$actionName,$summary,$actionName==='所属ID変更'?null:$before,$actionName==='所属ID変更'?null:$after,$now);
        mark_availability_publish_pending($pdo);
        $pdo->commit();
        if ($sessionRevision !== null) $_SESSION['auth_revision'] = $sessionRevision;
        attempt_availability_publish($pdo, $state, $nextVersion);
        respond(bootstrap_payload($pdo));
    } catch (InvalidArgumentException $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        respond(['error'=>$error->getMessage()], 422);
    } catch (PDOException $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if ((string)$error->getCode() === '23000') respond(['error'=>'このアカウントIDは既に使用されています'], 409);
        error_log('Member account update failed: ' . $error->getMessage());
        respond(['error'=>'ユーザー情報を保存できませんでした'], 500);
    }
}

if ($action === 'import-holidays') {
    require_post();
    require_admin();
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 2 * KPTC_HOLIDAY_MAX_BYTES) respond(['error'=>'送信データが大きすぎます'], 413);
    $operation = $_POST['operation'] ?? '';
    if ($operation === 'preview') unset($_SESSION['holiday_import_preview']);
    $file = $_FILES['file'] ?? null;
    if (!in_array($operation, ['preview','apply'], true) || !is_array($file) || ($file['error'] ?? -1) !== UPLOAD_ERR_OK
        || !is_string($file['tmp_name'] ?? null) || !is_uploaded_file($file['tmp_name'])) respond(['error'=>'内閣府公式CSVを選択してください（最大1MiB）'], 422);
    if ((int)($file['size'] ?? 0) > KPTC_HOLIDAY_MAX_BYTES) respond(['error'=>'CSVは1MiB以下にしてください'], 413);
    try {
        $raw = file_get_contents($file['tmp_name'], false, null, 0, KPTC_HOLIDAY_MAX_BYTES + 1);
        if ($raw === false) throw new InvalidArgumentException('CSVを読み込めません');
        $items = kptc_holidays_parse_csv($raw);
        $fileHash = hash('sha256', $raw);
        $receipt = $_SESSION['holiday_import_preview'] ?? [];
        if ($operation === 'apply' && (!is_array($receipt) || ($receipt['expiresAt'] ?? 0) < time()
            || !hash_equals((string)($receipt['fileHash'] ?? ''), $fileHash)
            || !hash_equals((string)($receipt['revision'] ?? ''), (string)($_POST['revision'] ?? '')))) {
            throw new KptcHolidayConflict('確認したCSVと一致しないか、確認から15分を過ぎています。内容確認をやり直してください');
        }
        $summary = kptc_holidays_import($items, $operation === 'apply', (string)($_POST['revision'] ?? ''));
        if ($operation === 'preview') $_SESSION['holiday_import_preview'] = ['fileHash'=>$fileHash,'revision'=>$summary['revision'],'expiresAt'=>time()+900];
        else {
            unset($_SESSION['holiday_import_preview']);
            $record = current_record($pdo);
            mark_availability_publish_pending($pdo);
            attempt_availability_publish($pdo, $record['state'], (int)$record['version']);
        }
        respond(bootstrap_payload($pdo) + ['holidayImportResult'=>$summary]);
    } catch (KptcHolidayConflict $error) {
        unset($_SESSION['holiday_import_preview']);
        respond(bootstrap_payload($pdo) + ['error'=>$error->getMessage()], 409);
    } catch (InvalidArgumentException $error) {
        unset($_SESSION['holiday_import_preview']);
        respond(['error'=>$error->getMessage()], 422);
    } catch (Throwable $error) {
        unset($_SESSION['holiday_import_preview']);
        error_log('Scheduler holiday import failed');
        respond(['error'=>'祝日データの保存・読込に失敗しました。管理者が保存先・権限を確認してください'], 500);
    }
}

if ($action === 'import-schedules') {
    require_post();
    $editor = require_admin();
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 2 * 1024 * 1024) respond(['error'=>'送信データが大きすぎます'], 413);
    $file = $_FILES['file'] ?? null;
    $operation = $_POST['operation'] ?? '';
    if (!in_array($operation, ['preview','apply'], true) || !is_array($file) || ($file['error'] ?? -1) !== UPLOAD_ERR_OK
        || !is_string($file['tmp_name'] ?? null) || !is_uploaded_file($file['tmp_name'])) respond(['error'=>'JSONファイルを選択してください（最大1MiB）'], 422);
    if ((int)$file['size'] > 1048576) respond(['error'=>'JSONは1MiB以下にしてください'], 413);
    $importCommitted = false;
    try {
        $raw = file_get_contents($file['tmp_name'], false, null, 0, 1048577);
        if ($raw === false) throw new InvalidArgumentException('ファイルを読み込めません');
        $items = kptc_import_document($raw);
        $pdo->beginTransaction();
        $record = current_record($pdo);
        if ((string)($record['version']) !== (string)($_POST['version'] ?? '')) {
            $pdo->rollBack(); respond(bootstrap_payload($pdo) + ['error'=>'他の変更がありました。再試行後に内容確認をやり直してください'], 409);
        }
        $plan = kptc_import_plan($items, $record['state']);
        $summary = array_diff_key($plan, ['schedules'=>true]);
        if ($operation === 'preview' || $plan['added'] === 0) {
            $pdo->rollBack(); respond(bootstrap_payload($pdo) + ['importResult'=>$summary]);
        }
        $state = $record['state'];
        $state['schedules'] = array_merge($state['schedules'], $plan['schedules']);
        $nextVersion = $record['version'] + 1;
        $now = date(DATE_ATOM);
        $before = json_encode($record['state'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $after = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1')->execute([$after,$nextVersion,$now]);
        $actorId = (string)$editor['member_id'];
        kptc_audit_record($pdo,$actorId,member_name($state,$actorId),'JSON取込','予定をJSONから'.$plan['added'].'件登録',$before,$after,$now);
        mark_availability_publish_pending($pdo);
        $pdo->commit();
        $importCommitted = true;
        attempt_availability_publish($pdo, $state, $nextVersion);
        respond(bootstrap_payload($pdo) + ['importResult'=>$summary]);
    } catch (InvalidArgumentException $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        respond(['error'=>$error->getMessage()], 422);
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('Schedule import failed');
        respond(['error'=>$importCommitted ? '予定の保存後に応答処理が失敗しました。ページを再読み込みして登録結果を確認してください' : '取込を保存できませんでした。予定は一括登録されていません'], 500);
    }
}

if ($action === 'save-delta') {
    /*
     * 予定全件ではなく変更分だけを受け取り、WAFのJSON反復項目制限を回避します。
     * version確認、監査ログ、公開JSON連携は従来の全件保存と同じ取引境界を維持します。
     */
    require_post();
    $editor = require_schedule_editor();
    $actorId = (string)$editor['member_id'];
    $input = body();
    $delta = $input['delta'] ?? null;
    if (!is_array($delta)) respond(['error'=>'差分保存データが不正です'], 422);
    $upserts = $delta['scheduleUpserts'] ?? [];
    $deleteIds = $delta['scheduleDeleteIds'] ?? [];
    if (!is_array($upserts) || !is_array($deleteIds) || count($upserts) > 500 || count($deleteIds) > 500) respond(['error'=>'予定の変更件数が不正です'], 422);
    $expectedVersion = (int)($input['version'] ?? 0);
    $pdo->beginTransaction();
    $record = current_record($pdo);
    if ($record['version'] !== $expectedVersion) {
        $pdo->rollBack();
        respond(bootstrap_payload($pdo) + ['error'=>'別の利用者による更新がありました'], 409);
    }
    $state = $record['state'];
    $membersChanged = array_key_exists('members', $delta);
    $categoriesChanged = array_key_exists('categories', $delta);
    if (($editor['role'] ?? '') !== 'admin' && ($membersChanged || $categoriesChanged)) {
        $pdo->rollBack();
        respond(['error'=>'一般ユーザーはユーザー・予定種別を変更できません'], 403);
    }
    // 旧画面などから空の差分が届いても、版番号・操作履歴・公開JSONを増やしません。
    if ($upserts === [] && $deleteIds === [] && !$membersChanged && !$categoriesChanged) {
        $pdo->rollBack();
        respond(bootstrap_payload($pdo));
    }
    if ($membersChanged) {
        if (!is_array($delta['members'])) { $pdo->rollBack(); respond(['error'=>'ユーザーデータが不正です'], 422); }
        try { kptc_validate_member_identity_update($record['state']['members'],$delta['members']); }
        catch(InvalidArgumentException $error) { $pdo->rollBack(); respond(['error'=>$error->getMessage()],422); }
        $state['members'] = array_values($delta['members']);
    }
    if ($categoriesChanged) {
        if (!is_array($delta['categories']) || count($delta['categories']) < 1) { $pdo->rollBack(); respond(['error'=>'予定種別データが不正です'], 422); }
        $state['categories'] = array_values($delta['categories']);
    }
    $memberIds = array_fill_keys(array_map('strval', array_column($state['members'], 'id')), true);
    $categoryNames = array_fill_keys(array_map('strval', array_column($state['categories'], 'name')), true);
    $scheduleMap = [];
    foreach ($state['schedules'] as $schedule) $scheduleMap[(string)($schedule['id'] ?? '')] = $schedule;
    foreach ($deleteIds as $deleteId) {
        if (!is_string($deleteId) || $deleteId === '') { $pdo->rollBack(); respond(['error'=>'削除する予定IDが不正です'], 422); }
        unset($scheduleMap[$deleteId]);
    }
    foreach ($upserts as $schedule) {
        if (!is_array($schedule)) { $pdo->rollBack(); respond(['error'=>'予定データが不正です'], 422); }
        unset($schedule['repeat'], $schedule['repeatUntil'], $schedule['reminderMinutes']);
        if (array_key_exists('location', $schedule) && (!is_string($schedule['location']) || strlen($schedule['location']) > 1000)) {
            $pdo->rollBack(); respond(['error'=>'場所は1000バイト以下の文字列で指定してください'], 422);
        }
        $id = trim((string)($schedule['id'] ?? ''));
        $memberId = (string)($schedule['memberId'] ?? '');
        $category = (string)($schedule['category'] ?? '');
        $date = (string)($schedule['date'] ?? '');
        $endDate = (string)($schedule['endDate'] ?? $date);
        $start = (string)($schedule['start'] ?? '');
        $end = (string)($schedule['end'] ?? '');
        if ($id === '' || strlen($id) > 120 || !isset($memberIds[$memberId]) || !isset($categoryNames[$category])
            || preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date) !== 1 || preg_match('/^\d{4}-\d{2}-\d{2}$/D', $endDate) !== 1
            || $endDate < $date || preg_match('/^\d{2}:\d{2}$/D', $start) !== 1 || preg_match('/^\d{2}:\d{2}$/D', $end) !== 1
            || trim((string)($schedule['title'] ?? '')) === '') {
            $pdo->rollBack();
            respond(['error'=>'予定データの内容が不正です'], 422);
        }
        $scheduleMap[$id] = $schedule;
    }
    $state['schedules'] = array_values($scheduleMap);
    $nextMemberIds = array_column($state['members'], 'id');
    $linkedMemberIds = $pdo->query('SELECT member_id FROM auth_users')->fetchAll(PDO::FETCH_COLUMN);
    foreach ($linkedMemberIds as $linkedMemberId) {
        if (!in_array($linkedMemberId, $nextMemberIds, true)) { $pdo->rollBack(); respond(bootstrap_payload($pdo) + ['error'=>'ログインアカウントがあるユーザーは削除できません'], 422); }
    }
    $before = json_encode($record['state'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $after = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $nextVersion = $record['version'] + 1;
    $now = date(DATE_ATOM);
    $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1')->execute([$after,$nextVersion,$now]);
    $name = member_name($state, $actorId);
    kptc_audit_record($pdo,$actorId,$name,(string)($input['action'] ?? '更新'),(string)($input['summary'] ?? 'データを更新'),$before,$after,$now);
    mark_availability_publish_pending($pdo);
    $pdo->commit();
    attempt_availability_publish($pdo, $state, $nextVersion);
    respond(bootstrap_payload($pdo));
}

if ($action === 'save') {
    // 受信時のversionが最新値と一致した場合だけ、状態と監査ログを同じ取引で更新します。
    require_post();
    $editor = require_schedule_editor();
    $actorId = (string)$editor['member_id'];
    $input = body();
    $state = $input['state'] ?? null;
    if (!is_array($state) || !isset($state['members'],$state['schedules'],$state['categories'])) respond(['error'=>'保存データが不正です'], 422);
    $state = strip_schedule_automation_fields($state);
    foreach ($state['schedules'] as $schedule) {
        if (is_array($schedule) && array_key_exists('location', $schedule) && (!is_string($schedule['location']) || strlen($schedule['location']) > 1000)) respond(['error'=>'場所は1000バイト以下の文字列で指定してください'], 422);
    }
    $nextMemberIds = array_column($state['members'], 'id');
    $linkedMemberIds = $pdo->query('SELECT member_id FROM auth_users')->fetchAll(PDO::FETCH_COLUMN);
    foreach ($linkedMemberIds as $linkedMemberId) {
        if (!in_array($linkedMemberId, $nextMemberIds, true)) respond(bootstrap_payload($pdo) + ['error'=>'ログインアカウントがあるユーザーは削除できません'], 422);
    }
    $expectedVersion = (int)($input['version'] ?? 0);
    $pdo->beginTransaction();
    $record = current_record($pdo);
    if ($record['version'] !== $expectedVersion) {
        $pdo->rollBack();
        respond(bootstrap_payload($pdo) + ['error'=>'別の利用者による更新がありました'], 409);
    }
    if (($editor['role'] ?? '') !== 'admin' && ($state['members'] !== $record['state']['members'] || $state['categories'] !== $record['state']['categories'])) {
        $pdo->rollBack();
        respond(['error'=>'一般ユーザーはユーザー・予定種別を変更できません'], 403);
    }
    try { kptc_validate_member_identity_update($record['state']['members'],$state['members']); }
    catch(InvalidArgumentException $error) { $pdo->rollBack(); respond(['error'=>$error->getMessage()],422); }
    $before = json_encode($record['state'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $after = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $nextVersion = $record['version'] + 1;
    $stmt = $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1');
    $stmt->execute([$after,$nextVersion,date(DATE_ATOM)]);
    $name = member_name($state, $actorId);
    kptc_audit_record($pdo,$actorId,$name,(string)($input['action'] ?? '更新'),(string)($input['summary'] ?? 'データを更新'),$before,$after);
    mark_availability_publish_pending($pdo);
    $pdo->commit();
    attempt_availability_publish($pdo, $state, $nextVersion);
    respond(bootstrap_payload($pdo));
}

if ($action === 'undo') {
    // 指定された監査ログのbefore_jsonを復元し、取り消し自体も新しい履歴として残します。
    require_post();
    $actor = require_admin();
    $actorId = (string)$actor['member_id'];
    $input = body();
    $auditId = (int)($input['auditId'] ?? 0);
    $expectedVersion = (int)($input['version'] ?? 0);
    $pdo->beginTransaction();
    $record = current_record($pdo);
    if ($record['version'] !== $expectedVersion) {
        $pdo->rollBack();
        respond(bootstrap_payload($pdo) + ['error'=>'別の利用者による更新がありました'], 409);
    }
    $stmt = $pdo->prepare('SELECT * FROM audit_logs WHERE id=? AND undone=0 AND before_json IS NOT NULL');
    $stmt->execute([$auditId]);
    $target = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$target) { $pdo->rollBack(); respond(['error'=>'取り消せない操作です'], 422); }
    $barrier=(int)$pdo->query("SELECT COALESCE(MAX(id),0) FROM audit_logs WHERE action IN ('ID体系移行','所属ID変更')")->fetchColumn();
    if ($auditId<=$barrier) { $pdo->rollBack(); respond(['error'=>'ID体系の変更以前の操作は取り消せません'],422); }
    // 旧体系の履歴を取り消した場合も、現在の所属・内線・予定種別へ正規化してから復元します。
    $restored = json_decode($target['before_json'], true);
    if (uses_legacy_organization_categories($restored)) $restored = migrate_organization_categories($restored);
    $restored = strip_schedule_automation_fields($restored);
    $restoredJson = json_encode($restored, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $nextVersion = $record['version'] + 1;
    $update = $pdo->prepare('UPDATE app_state SET payload=?,version=?,updated_at=? WHERE id=1');
    $update->execute([$restoredJson,$nextVersion,date(DATE_ATOM)]);
    $pdo->prepare('UPDATE audit_logs SET undone=1 WHERE id=?')->execute([$auditId]);
    $name = member_name($restored, $actorId);
    kptc_audit_record($pdo,$actorId,$name,'取り消し','「'.$target['summary'].'」を取り消し',json_encode($record['state'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),$restoredJson);
    mark_availability_publish_pending($pdo);
    $pdo->commit();
    attempt_availability_publish($pdo, $restored, $nextVersion);
    respond(bootstrap_payload($pdo));
}

respond(['error'=>'不明な操作です'], 404);
