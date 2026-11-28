<?php
declare(strict_types=1);
/* 公開可能な祝日だけを別JSONへ出力。内部の保存先・設定・取込情報は含めません。 */
require_once __DIR__ . '/scheduler-holidays.php';

function kptc_public_holidays_path(): string {
    $configured = trim((string)(getenv('KPTC_PUBLIC_HOLIDAYS_JSON') ?: ''));
    $availability = trim((string)(getenv('KPTC_PUBLIC_AVAILABILITY_JSON') ?: '')) ?: dirname(__DIR__, 2) . '/GW/public-availability.json';
    return $configured !== '' ? $configured : dirname($availability) . '/public-holidays.json';
}

function kptc_validate_public_holidays(array $document): array {
    $keys = array_keys($document); sort($keys);
    if ($keys !== ['holidays','revision','schemaVersion','updatedAt','years'] || $document['schemaVersion'] !== 1
        || !is_string($document['revision']) || !preg_match('/^[a-f0-9]{64}$/D', $document['revision'])
        || !is_string($document['updatedAt']) || DateTimeImmutable::createFromFormat(DATE_ATOM, $document['updatedAt']) === false) throw new InvalidArgumentException('公開祝日JSONの形式が不正です');
    $holidays = kptc_holidays_validate_map($document['holidays']);
    $years = array_values(array_unique(array_map(static fn(string $date): int => (int)substr($date,0,4), array_keys($holidays))));
    if ($document['years'] !== $years || !hash_equals(kptc_holidays_revision($holidays), $document['revision'])) throw new InvalidArgumentException('公開祝日JSONの年・確認値が不正です');
    return $document;
}

function kptc_export_public_holidays(): array {
    $summary = kptc_holidays_load();
    $holidays = array_column($summary['items'],'name','date');
    $document = ['schemaVersion'=>1,'revision'=>$summary['revision'],'updatedAt'=>gmdate(DATE_ATOM),
        'years'=>array_map('intval',array_keys($summary['years'])),'holidays'=>$holidays];
    kptc_validate_public_holidays($document);
    $path = kptc_public_holidays_path();
    $directory = dirname($path);
    if (!is_dir($directory) && !mkdir($directory,0755,true) && !is_dir($directory)) throw new RuntimeException('公開祝日出力先を作成できません');
    $lock = fopen($path . '.lock','c');
    if ($lock === false) throw new RuntimeException('公開祝日出力をロックできません');
    $temporary = '';
    try {
        chmod($path . '.lock',0600);
        if (!flock($lock,LOCK_EX)) throw new RuntimeException('公開祝日出力をロックできません');
        // ロック待機中のCSV追加も反映し、古いスナップショットで上書きしません。
        $summary = kptc_holidays_load();
        $document['holidays'] = array_column($summary['items'],'name','date');
        $document['revision'] = $summary['revision'];
        $document['years'] = array_map('intval',array_keys($summary['years']));
        $document['updatedAt'] = gmdate(DATE_ATOM);
        $json = json_encode($document,JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
        if (strlen($json) > KPTC_HOLIDAY_MAX_BYTES) throw new RuntimeException('公開祝日JSONが大きすぎます');
        $created = tempnam($directory,'.public-holidays-');
        if ($created === false) throw new RuntimeException('公開祝日JSONの一時ファイルを作成できません');
        $temporary = $created;
        if (file_put_contents($temporary,$json) !== strlen($json) || !chmod($temporary,0644)) throw new RuntimeException('公開祝日JSONを書き込めません');
        kptc_validate_public_holidays(json_decode(file_get_contents($temporary),true,32,JSON_THROW_ON_ERROR));
        if (!rename($temporary,$path)) throw new RuntimeException('公開祝日JSONを置換できません');
        return $document;
    } finally {
        if ($temporary !== '' && is_file($temporary)) unlink($temporary);
        flock($lock,LOCK_UN); fclose($lock);
    }
}

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath((string)$_SERVER['SCRIPT_FILENAME']) === __FILE__) { http_response_code(404); exit; }
