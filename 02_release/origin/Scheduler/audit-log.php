<?php
declare(strict_types=1);

/* 操作主体の内部IDは維持し、入口の3桁IDを別列に保存します。 */
function kptc_audit_initialize(PDO $pdo): void {
    if ($pdo->query("SELECT value FROM app_meta WHERE key='audit_portal_id_v1'")->fetchColumn() === '1') return;
    $pdo->beginTransaction();
    try {
        $pdo->exec("UPDATE app_meta SET value=value WHERE key='audit_portal_id_v1'");
        $columns = $pdo->query('PRAGMA table_info(audit_logs)')->fetchAll(PDO::FETCH_COLUMN, 1);
        if (!in_array('portal_user_id', $columns, true)) $pdo->exec('ALTER TABLE audit_logs ADD COLUMN portal_user_id TEXT');
        // 過去の実操作者を推測せず、指定された旧氏名にだけ整理用IDを付けます。
        $pdo->exec("UPDATE audit_logs SET portal_user_id='999' WHERE portal_user_id IS NULL AND trim(actor_name)='小山主研' AND actor_id<>'system'");
        $pdo->exec("INSERT OR REPLACE INTO app_meta(key,value) VALUES('audit_portal_id_v1','1')");
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
}

function kptc_audit_record(PDO $pdo, string $actorId, string $actorName, string $action, string $summary, ?string $before, ?string $after, ?string $at = null): void {
    // リクエスト本文のIDではなく、検証済みtokenから開始したセッションだけを参照。
    $portalId = (string)($_SESSION['portal_user_id'] ?? '');
    if (preg_match('/^[0-9]{3}$/D', $portalId) !== 1) throw new RuntimeException('操作履歴の入口IDを確認できません');
    $pdo->prepare('INSERT INTO audit_logs(actor_id,actor_name,portal_user_id,action,summary,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)')
        ->execute([$actorId,$actorName,$portalId,$action,$summary,$before,$after,$at ?? date(DATE_ATOM)]);
}

function kptc_audit_actor_label(array $row): string {
    if (($row['actor_id'] ?? '') === 'system') return 'システム';
    $portalId = (string)($row['portal_user_id'] ?? '');
    return preg_match('/^[0-9]{3}$/D', $portalId) === 1 ? 'ID ' . $portalId : '不明（旧履歴）';
}

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath((string)$_SERVER['SCRIPT_FILENAME']) === __FILE__) { http_response_code(404); exit; }
