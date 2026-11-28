<?php
declare(strict_types=1);
require __DIR__ . '/../origin/shared/public/scheduler-holidays.php';

function holiday_check(bool $condition, string $message): void { if (!$condition) throw new RuntimeException($message); }
function holiday_reject(callable $action, string $class = InvalidArgumentException::class): void {
    try { $action(); } catch (Throwable $error) { if ($error instanceof $class) return; throw $error; }
    throw new RuntimeException('Expected rejection: ' . $class);
}
$directory = sys_get_temp_dir() . '/kptc-holidays-test-' . bin2hex(random_bytes(8));
mkdir($directory, 0700);
putenv('KPTC_INTERNAL_SCHEDULER_DB=' . $directory . '/scheduler.sqlite');
putenv('KPTC_SCHEDULER_HOLIDAYS_JSON');
$header = '国民の祝日・休日月日,国民の祝日・休日名称';
try {
    holiday_check(kptc_holidays_path() === $directory . '/holidays.json', 'Default must be next to private DB');
    $initial = kptc_holidays_load();
    holiday_check($initial['count'] === 1067, 'Official seed count');
    holiday_check(array_keys($initial['years']) === range(1955,2027), 'All 73 years present');
    holiday_check($initial['items'][0] === ['date'=>'1955-01-01','name'=>'元日'], 'Earliest seed');
    holiday_check(end($initial['items']) === ['date'=>'2027-11-23','name'=>'勤労感謝の日'], 'Latest seed');
    $path = kptc_holidays_path();
    holiday_check((fileperms($path) & 0777) === 0600, 'Private JSON permissions');
    holiday_check((fileperms($path . '.lock') & 0777) === 0600, 'Private lock permissions');
    $original = file_get_contents($path);
    holiday_check(kptc_holidays_load() === $initial && file_get_contents($path) === $original, 'Initial data is not overwritten');

    $utf8 = $header . "\r\n2028/1/1,元日\r\n2028/2/29,うるう日テスト\r\n";
    $parsed = kptc_holidays_parse_csv($utf8);
    holiday_check($parsed === ['2028-01-01'=>'元日','2028-02-29'=>'うるう日テスト'], 'Date normalization and leap year');
    holiday_check(kptc_holidays_parse_csv(mb_convert_encoding($utf8,'SJIS-win','UTF-8')) === $parsed, 'Official CP932 encoding');
    holiday_check(kptc_holidays_parse_csv("\xef\xbb\xbf" . $utf8) === $parsed, 'UTF-8 BOM');
    holiday_check(kptc_holidays_parse_csv('"国民の祝日・休日月日","国民の祝日・休日名称"' . "\n\"2028/1/1\",\"元,日\"\n") === ['2028-01-01'=>'元,日'], 'Quoted CSV field');
    foreach (['', $header, 'date,name' . "\n2028/1/1,元日", $header . "\n2027/2/29,不正", $header . "\n2028/13/1,不正", $header . "\n2028/1/1,", $header . "\n2028/1/1,元日,余分", $header . "\n2028/1/1,元日\n2028/1/1,元日", $header . "\n2028/1/1,\"閉じない", $header . "\n2028/1/1,名前\"", $header . "\n2028/1/1,不正\0文字", str_repeat('x',1048577)] as $bad) {
        holiday_reject(fn()=>kptc_holidays_parse_csv($bad));
        holiday_check(file_get_contents($path) === $original, 'Invalid CSV leaves original untouched');
    }

    $incoming = kptc_holidays_parse_csv($header . "\n2027/1/1,元日\n2027/1/11,異なる名称\n2028/1/1,元日\n");
    $plan = kptc_holidays_import($incoming);
    holiday_check($plan['count'] === 3 && $plan['added'] === 1 && $plan['skipped'] === 1 && $plan['conflictCount'] === 1, 'Preview counts');
    holiday_check($plan['conflicts'][0]['existingName'] === '成人の日', 'Conflicts show retained name');
    holiday_check(file_get_contents($path) === $original, 'Preview is read only');
    holiday_reject(fn()=>kptc_holidays_import($incoming,true,'stale-revision'), KptcHolidayConflict::class);
    holiday_check(file_get_contents($path) === $original, 'Conflict is read only');
    $applied = kptc_holidays_import($incoming,true,$plan['revision']);
    holiday_check($applied['added'] === 1, 'One addition');
    $after = kptc_holidays_load();
    holiday_check($after['count'] === 1068 && $after['years'][2028] === 1, 'Added future year available');
    holiday_check($after['revision'] !== $initial['revision'], 'Revision advances');
    $document = kptc_holidays_read($path);
    holiday_check($document['holidays']['2027-01-11'] === '成人の日', 'Existing names never overwritten');
    holiday_check($document['source']['csvSha256'] === json_decode($original,true)['source']['csvSha256'], 'Seed provenance retained');
    holiday_check(kptc_holidays_import($incoming,true,$after['revision'])['added'] === 0, 'Reimport idempotent');
    holiday_check(kptc_holidays_load() === $after, 'No new timestamp/write on no-op');
    holiday_reject(fn()=>kptc_holidays_import(['2028-01-02'=>'別管理者追加'],true,$plan['revision']), KptcHolidayConflict::class);
    holiday_check(!isset(kptc_holidays_read($path)['holidays']['2028-01-02']), 'Concurrent stale writer rejected');
    holiday_check(glob($directory . '/.holidays-*') === [], 'No temporary files remain');

    // 保存途中の検証失敗は既存ファイルに影響しません。
    $beforeFailure = file_get_contents($path);
    $invalidDocument = $document; $invalidDocument['holidays']['2028-02-30']='不正日付';
    holiday_reject(fn()=>kptc_holidays_write($path,$invalidDocument));
    holiday_check(file_get_contents($path) === $beforeFailure, 'Atomic write keeps last good data');
    holiday_check(glob($directory . '/.holidays-*') === [], 'Failed write cleans temporary file');
    // 壊れた運用JSONを同梱初期データで勝手に置き換えません。
    file_put_contents($path, '{broken');
    holiday_reject(fn()=>kptc_holidays_load(), JsonException::class);
    holiday_check(file_get_contents($path) === '{broken', 'Corruption does not reset data');
    echo "Holiday tests OK: official 1955–2027 seed, CP932/UTF-8, strict CSV validation, preview, append-only merge, conflict locking, persistence and atomic failure\n";
} finally {
    putenv('KPTC_INTERNAL_SCHEDULER_DB'); putenv('KPTC_SCHEDULER_HOLIDAYS_JSON');
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($directory, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST) as $file) {
        if ($file->isDir()) rmdir($file->getPathname()); else unlink($file->getPathname());
    }
    rmdir($directory);
}
