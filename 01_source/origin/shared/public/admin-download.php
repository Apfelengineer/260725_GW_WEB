<?php
declare(strict_types=1);

/* 固定3種類だけ。権限・CSRFはapi.phpで検証し、実パスを要求本文から受け取りません。 */
require_once __DIR__ . '/scheduler-backup.php';
require_once __DIR__ . '/availability-contract.php';
require_once __DIR__ . '/public-holidays.php';

function kptc_download_definitions(): array {
    $database = trim((string)(getenv('KPTC_INTERNAL_SCHEDULER_DB') ?: '')) ?: dirname(__DIR__, 2) . '/GW/group-watcher.sqlite';
    return [
        'backup'=>['name'=>'scheduler-latest.json','title'=>'バックアップJSON','path'=>trim((string)(getenv('KPTC_SCHEDULER_BACKUP_JSON') ?: '')) ?: dirname($database) . '/backups/scheduler-latest.json','limit'=>16*1024*1024],
        'availability'=>['name'=>'public-availability.json','title'=>'公開空き状況JSON','path'=>kptc_availability_json_path(),'limit'=>131072],
        'holidays'=>['name'=>'public-holidays.json','title'=>'公開祝日JSON','path'=>kptc_public_holidays_path(),'limit'=>1048576],
    ];
}

function kptc_prepare_download(string $kind): array {
    $definition = kptc_download_definitions()[$kind] ?? null;
    if ($definition === null) throw new InvalidArgumentException('ダウンロードの種類が不正です');
    $path = $definition['path'];
    if (is_link($path) || !is_file($path)) throw new RuntimeException('ファイルが未作成か、保存先を確認できません');
    $handle = @fopen($path,'rb');
    if ($handle === false) throw new RuntimeException('ファイルを読み込めません');
    try { $raw = stream_get_contents($handle,$definition['limit']+1); }
    finally { fclose($handle); }
    if (!is_string($raw) || strlen($raw) > $definition['limit']) throw new RuntimeException('ファイルが大きすぎます。管理者がサーバーから取得してください');
    $document = json_decode($raw,true,64,JSON_THROW_ON_ERROR);
    if (!is_array($document)) throw new RuntimeException('JSONの形式が不正です');
    $metadata = ['kind'=>$kind,'filename'=>$definition['name'],'title'=>$definition['title'],'ready'=>true,'bytes'=>strlen($raw)];
    if ($kind === 'backup') {
        if (!is_array($document['payload'] ?? null) || !is_string($document['sha256'] ?? null)
            || !hash_equals(hash('sha256',kptc_backup_json($document['payload'])),$document['sha256'])) throw new RuntimeException('バックアップの整合性確認に失敗しました');
        kptc_backup_validate($document['payload']);
        $payload = $document['payload'];
        $metadata += ['updatedAt'=>$payload['createdAt'],'fromDate'=>$payload['fromDate'],'sourceVersion'=>$payload['sourceVersion'],'count'=>count($payload['state']['schedules'])];
    } elseif ($kind === 'availability') {
        kptc_validate_public_availability($document);
        if ($document['schemaVersion'] !== 2) throw new RuntimeException('公開JSONの版が不正です');
        $metadata += ['updatedAt'=>$document['updatedAt'],'sourceVersion'=>$document['sourceVersion'],'rangeStart'=>$document['rangeStart'],'rangeEnd'=>$document['rangeEnd']];
    } else {
        kptc_validate_public_holidays($document);
        $metadata += ['updatedAt'=>$document['updatedAt'],'revision'=>$document['revision'],'count'=>count($document['holidays'])];
    }
    // 検証した同一バイト列を返す。再生成・ファイル更新・外部サーバーへの接続はしません。
    return ['metadata'=>$metadata,'contents'=>$raw];
}

function kptc_download_info(): array {
    $files = [];
    foreach (kptc_download_definitions() as $kind=>$definition) {
        try { $files[] = kptc_prepare_download($kind)['metadata']; }
        catch (Throwable $error) {
            $files[] = ['kind'=>$kind,'filename'=>$definition['name'],'title'=>$definition['title'],'ready'=>false,'error'=>'未作成・読込不可・形式不正、または容量上限超過です。管理者がサーバーの生成状況を確認してください'];
        }
    }
    return $files;
}

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath((string)$_SERVER['SCRIPT_FILENAME']) === __FILE__) { http_response_code(404); exit; }
