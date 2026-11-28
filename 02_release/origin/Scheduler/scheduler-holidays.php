<?php
declare(strict_types=1);

/* Scheduler専用の祝日管理。公式CSVを検証し、非公開の永続JSONへ追加だけを行います。
 * 公開Calendarの祝日一覧・公開用JSON・予定DBは変更しません。
 */
const KPTC_HOLIDAY_MAX_BYTES = 1048576;
const KPTC_HOLIDAY_MAX_ROWS = 10000;

final class KptcHolidayConflict extends RuntimeException {}

function kptc_holidays_path(): string {
    $configured = trim((string)(getenv('KPTC_SCHEDULER_HOLIDAYS_JSON') ?: ''));
    if ($configured !== '') return $configured;
    $database = trim((string)(getenv('KPTC_INTERNAL_SCHEDULER_DB') ?: '')) ?: dirname(__DIR__, 2) . '/GW/group-watcher.sqlite';
    return dirname($database) . '/holidays.json';
}

function kptc_holidays_name(mixed $name): string {
    if (!is_string($name) || !mb_check_encoding($name, 'UTF-8') || trim($name) === ''
        || strlen($name) > 200 || preg_match('/[\x00-\x1f\x7f]/u', $name)) {
        throw new InvalidArgumentException('祝日名が空欄、長すぎる、または不正な文字を含みます');
    }
    return trim($name);
}

function kptc_holidays_validate_map(mixed $holidays): array {
    if (!is_array($holidays) || $holidays === [] || count($holidays) > KPTC_HOLIDAY_MAX_ROWS) {
        throw new InvalidArgumentException('祝日データの件数が不正です（1〜10000件）');
    }
    foreach ($holidays as $date => $name) {
        if (!is_string($date) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $date, $m)
            || (int)$m[1] < 1900 || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
            throw new InvalidArgumentException('祝日の日付が不正です');
        }
        $holidays[$date] = kptc_holidays_name($name);
    }
    ksort($holidays, SORT_STRING);
    return $holidays;
}

/** CP932（公式CSV）とUTF-8を受理。壊れた引用符や列数も黙って補正しません。 */
function kptc_holidays_parse_csv(string $raw): array {
    if ($raw === '' || strlen($raw) > KPTC_HOLIDAY_MAX_BYTES) throw new InvalidArgumentException('CSVは空でない1MiB以下のファイルにしてください');
    if (str_starts_with($raw, "\xef\xbb\xbf")) $raw = substr($raw, 3);
    if (!mb_check_encoding($raw, 'UTF-8')) {
        if (!mb_check_encoding($raw, 'SJIS-win')) throw new InvalidArgumentException('CSVの文字コードはCP932またはUTF-8にしてください');
        $raw = mb_convert_encoding($raw, 'UTF-8', 'SJIS-win');
    }
    if (str_contains($raw, "\0")) throw new InvalidArgumentException('CSVに不正な文字があります');
    $raw = str_replace(["\r\n", "\r"], "\n", $raw);
    $lines = explode("\n", $raw);
    $holidays = [];
    $headerSeen = false;
    foreach ($lines as $index => $line) {
        if (trim($line) === '') continue;
        // 公式は日付・名称の2列。引用符はフィールド全体を囲む場合だけ許可。
        if (!preg_match('/^(?:"(?:[^"\n]|"")*"|[^",\n]*),(?:"(?:[^"\n]|"")*"|[^",\n]*)$/uD', $line)) {
            throw new InvalidArgumentException('CSVの' . ($index + 1) . '行目の列数または引用符が不正です');
        }
        $fields = str_getcsv($line, ',', '"', '');
        if (!$headerSeen) {
            if ($fields !== ['国民の祝日・休日月日','国民の祝日・休日名称']) throw new InvalidArgumentException('内閣府公式CSVの見出し（日付・名称の2列）を確認してください');
            $headerSeen = true;
            continue;
        }
        if (!preg_match('/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/D', trim($fields[0]), $m)
            || (int)$m[1] < 1900 || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
            throw new InvalidArgumentException('CSVの' . ($index + 1) . '行目の日付が不正です');
        }
        $date = sprintf('%04d-%02d-%02d', (int)$m[1], (int)$m[2], (int)$m[3]);
        if (isset($holidays[$date])) throw new InvalidArgumentException('CSV内で日付が重複しています: ' . $date);
        $holidays[$date] = kptc_holidays_name($fields[1]);
        if (count($holidays) > KPTC_HOLIDAY_MAX_ROWS) throw new InvalidArgumentException('祝日は10000件以下にしてください');
    }
    return kptc_holidays_validate_map($holidays);
}

function kptc_holidays_revision(array $holidays): string {
    return hash('sha256', json_encode($holidays, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
}

function kptc_holidays_read(string $path): array {
    $raw = file_get_contents($path, false, null, 0, KPTC_HOLIDAY_MAX_BYTES + 1);
    if ($raw === false || strlen($raw) > KPTC_HOLIDAY_MAX_BYTES) throw new RuntimeException('祝日JSONを読み込めません');
    $document = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($document) || ($document['schemaVersion'] ?? null) !== 1 || !is_string($document['updatedAt'] ?? null)) throw new RuntimeException('祝日JSONの形式が不正です');
    $document['holidays'] = kptc_holidays_validate_map($document['holidays'] ?? null);
    return $document;
}

/** 完成した一時ファイルの再読込検証後だけ置換。失敗時は既存JSONを維持。 */
function kptc_holidays_write(string $path, array $document): void {
    $json = json_encode($document, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
    if (strlen($json) > KPTC_HOLIDAY_MAX_BYTES) throw new InvalidArgumentException('保存後の祝日JSONが1MiBを超えます');
    $temporary = tempnam(dirname($path), '.holidays-');
    if ($temporary === false) throw new RuntimeException('祝日JSONの一時ファイルを作成できません');
    try {
        if (!chmod($temporary, 0600) || file_put_contents($temporary, $json) !== strlen($json)) throw new RuntimeException('祝日JSONを書き込めません');
        $check = kptc_holidays_read($temporary);
        if ($check !== $document) throw new RuntimeException('祝日JSONの保存確認に失敗しました');
        if (!rename($temporary, $path)) throw new RuntimeException('祝日JSONを置き換えられません');
    } finally { if (is_file($temporary)) unlink($temporary); }
}

function kptc_holidays_locked(callable $operation): mixed {
    $path = kptc_holidays_path();
    $directory = dirname($path);
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) throw new RuntimeException('祝日の保存フォルダを作成できません');
    $lock = fopen($path . '.lock', 'c');
    if ($lock === false) throw new RuntimeException('祝日の保存ロックを開けません');
    try {
        if (!chmod($path . '.lock', 0600) || !flock($lock, LOCK_EX)) throw new RuntimeException('祝日の保存ロックを取得できません');
        // 新規構築・既存DBの更新時とも、未作成の場合だけ公式初期データを配置。
        if (!file_exists($path)) kptc_holidays_write($path, kptc_holidays_read(__DIR__ . '/holidays-initial.json'));
        return $operation($path, kptc_holidays_read($path));
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}

function kptc_holidays_summary(array $document): array {
    $years = [];
    $items = [];
    foreach ($document['holidays'] as $date => $name) {
        $year = substr($date, 0, 4);
        $years[$year] = ($years[$year] ?? 0) + 1;
        $items[] = ['date'=>$date,'name'=>$name];
    }
    return ['items'=>$items,'count'=>count($items),'years'=>$years,'updatedAt'=>$document['updatedAt'],'revision'=>kptc_holidays_revision($document['holidays'])];
}

function kptc_holidays_load(): array {
    return kptc_holidays_locked(static fn(string $path, array $document): array => kptc_holidays_summary($document));
}

function kptc_holidays_plan(array $incoming, array $current): array {
    $additions = []; $conflicts = []; $skipped = 0;
    foreach ($incoming as $date => $name) {
        if (!isset($current[$date])) $additions[$date] = $name;
        elseif ($current[$date] === $name) $skipped++;
        else $conflicts[] = ['date'=>$date,'name'=>$name,'existingName'=>$current[$date]];
    }
    return ['count'=>count($incoming),'added'=>count($additions),'skipped'=>$skipped,'conflictCount'=>count($conflicts),
        'items'=>array_slice(array_map(static fn(string $date, string $name): array => ['date'=>$date,'name'=>$name], array_keys($additions), array_values($additions)),0,100),
        'conflicts'=>array_slice($conflicts,0,100),'additions'=>$additions];
}

function kptc_holidays_import(array $incoming, bool $apply = false, string $expectedRevision = ''): array {
    $incoming = kptc_holidays_validate_map($incoming);
    return kptc_holidays_locked(static function (string $path, array $document) use ($incoming, $apply, $expectedRevision): array {
        $revision = kptc_holidays_revision($document['holidays']);
        if ($apply && !hash_equals($revision, $expectedRevision)) throw new KptcHolidayConflict('他の管理者が祝日を更新しました。内容確認をやり直してください');
        $plan = kptc_holidays_plan($incoming, $document['holidays']);
        $combined = kptc_holidays_validate_map($document['holidays'] + $plan['additions']);
        $candidate = $document;
        $candidate['holidays'] = $combined;
        if (strlen(json_encode($candidate, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)) + 1 > KPTC_HOLIDAY_MAX_BYTES) {
            throw new InvalidArgumentException('保存後の祝日JSONが1MiBを超えます');
        }
        if ($apply && $plan['added'] > 0) {
            $document['holidays'] = $combined;
            $document['updatedAt'] = gmdate(DATE_ATOM);
            kptc_holidays_write($path, $document);
        }
        unset($plan['additions']);
        return $plan + ['revision'=>$revision];
    });
}

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath((string)$_SERVER['SCRIPT_FILENAME']) === __FILE__) { http_response_code(404); exit; }
