# KPTC Scheduler

Group Watcher 3.65 の主要機能を、PC・タブレット・スマートフォンから利用できるよう「KPTC Scheduler」として再設計したWEBブラウザ版です。

正式構成は、内部SchedulerをOrigin、静的公開CalendarをTamanegiの別サーバーへ配置します。OriginのPHP APIと非公開SQLiteで予定を共有し、専用配信担当が空き状況JSONと祝日JSONをSFTPでTamanegiへ送ります。Calendarは両JSONを読み、PHP・DB・秘密鍵を使用しません。スケジューラーは社内入口のCBC tokenで一般モードへ入り、パスワード確認後だけ管理者モードへ切り替わります。

## GitHubのフォルダ構成

- `01_source/origin/Scheduler/`: SchedulerのHTML・React起動点
- `01_source/origin/Calendar/`: CalendarのHTML・React起動点
- `01_source/origin/shared/`: 両画面のReact・PHP原本
- `02_release/origin/Scheduler/`: OriginサーバーのScheduler配下へ配置する完成物
- `02_release/tamanegi/Calendar/`: TamanegiサーバーのCalendar配下へ配置する完成物
- `02_release/renkon/`: 社内システムからの接続を試す模擬サイト（開発・確認専用）
- `docs/`: 専門外の方向けDocker構築手順書（HTML）
- `docker/origin/Scheduler/`・`docker/tamanegi/Calendar/`: Scheduler・静的CalendarのDockerfileと設定例。配信担当は`docker/publisher/`

ビルド前とビルド後を明確に分離しています。`02_release`にはデータベース、実環境設定、秘密鍵、公開JSON、ログを含めません。

別サーバーでの構築は[Docker簡易参考](docker/README.md)と[HTML構築手順書](docs/KPTC_Scheduler_Docker構築手順書.html)を参照してください。Originは`compose.origin-split.yaml`、Tamanegiは`compose.tamanegi.yaml`を使用します。旧同一サーバーの`compose.origin-single.yaml`は既存デモ・互換試験専用です。開発原本のorigin配下という分類は設置先を意味せず、公開完成物・Docker定義はTamanegi用へ分離しています。

## システム資料

[資料一覧](docs/README.md)に、恒久マニュアルと補足資料をまとめています。特定の障害・更新に対する手順は、[一時対応資料・障害履歴](docs/temporary-guides/README.md)へ分けて保管します。

- [取扱説明書：予定操作・JSON一括作成と取込（HTML）](docs/KPTC_Scheduler_取扱説明書.html)
- [要件定義書（HTML）](docs/KPTC_Scheduler_要件定義書.html)
- [外部設計書：画面・操作・入出力（HTML）](docs/KPTC_Scheduler_外部設計書.html)
- [内部設計書：構成・データ・処理（HTML）](docs/KPTC_Scheduler_内部設計書.html)
- [プログラム設計書：ファイル・関数・API・試験（HTML）](docs/KPTC_Scheduler_プログラム設計書.html)
- [専門外の方向けDocker構築手順書（HTML）](docs/KPTC_Scheduler_Docker構築手順書.html)
- [Tamanegi専用構築手順書：公開カレンダー担当者向け（HTML）](docs/KPTC_Scheduler_Tamanegi構築手順書.html)

## 実装済み

- 日・週・月のスケジュール表示切替と前後期間への移動
- 月曜始まり・土日を含む7日間の週表示
- 日・週・月でのグループ／個人単位の表示切替と、メンバー名・所属の検索
- 管理者モードで保存済みのバックアップ・公開空き状況・公開祝日バックアップファイル取得（日時・対象範囲・配信状態を表示）
- 操作履歴は入口の3桁IDを表示。旧「小山主研」の履歴には999を割当（内部ユーザーID・認証は維持）
- 予定の新規登録、全ユーザーの予定編集・削除、メモ、非公開設定
- 開始日・終了日を指定する複数日予定
- 時間指定に加え、終日・午前（9:00〜12:00）・午後（13:00〜17:00）の時間帯選択
- 2026年・2027年の国民の祝日表示
- 日付欄のダブルクリック登録と、ドラッグ＆ドロップによる日付・ユーザー間の移動
- 予定の右クリックメニュー（コピー・切り取り・削除）と日付枠の右クリックメニュー（新規予定・貼り付け）
- Shift＋クリックによる予定の複数選択と、複数予定の一括コピー・貼り付け・削除
- キーボード操作（Ctrl/Cmd+C、Ctrl/Cmd+V、Delete、Esc）
- ユーザーと予定種別の追加・編集・削除
- renkonのCBC暗号化トークンを確認し、ログイン画面なしで予定表を開く一般モード
- パスワード確認、連続失敗時の一時ロックを備えた管理者モード切り替え
- 管理者モードでのユーザー・試験室・予定種別管理と管理者パスワード変更
- 操作履歴、変更者記録、直前操作の取り消し・削除復元
- 「試験室」グループと3つの試験室ユーザー
- 電波暗室・電磁波妨害評価装置(G-TEM)・パルスサージシステムそれぞれの直近3か月空き状況ページ
- 土日祝日の色分け、午前／午後予約、メンテナンス、満室時のキャンセル待ち表示
- PHPなしの静的カレンダーと、内部DB・公開JSON・転送鍵の分離
- 当月を含む3か月分のJSON検証、世代確認、一時ファイルからの一括置換
- local配信からSFTP配信への設定切替、30秒間隔の再試行と監視
- Scheduler用／Calendar用の配布ファイル完全分離
- PC／スマートフォン対応のレスポンシブ表示
- Open Graph共有画像と日本語メタ情報

## 開発

Node.js 22.13以上とpnpmを使用します。画面はVite＋React、内部保存・公開JSON生成はPHP、配信担当はPython＋OpenSSHで動作します。

```bash
cd 01_source
pnpm install
pnpm run dev
```

配布用ビルド:

```bash
cd 01_source
pnpm run build
pnpm run check
pnpm test
```

`pnpm run build` は次の配布物とSHA256SUMSを生成します。

- `02_release/origin/Scheduler`: スケジューラー画面、内部API、認証、送信・再送・監視コマンド
- `02_release/tamanegi/Calendar`: 静的HTML・CSS・JavaScript・画像（PHPなし）
- `02_release/renkon`: 3桁のユーザーID入力欄、暗号化トークン発行入口、カレンダーリンクを備える社内ポータル模擬画面
- `02_release/converter`: 作業PC上の独立オフライン変換ツール

`renkon`は連携確認用であり、本番のOrigin構築には不要です。実運用では既存の社内システムが同じ役割を担うため、`02_release/renkon`を配置しません。

外部用には `api.php`、`auth.php`、管理コマンド、SQLite接続処理を含めません。「試験室予約」は`KPTC_PUBLIC_AVAILABILITY_PAGE_URL=https://tamanegi.example.jp/Calendar/`で指定します。開発用の`VITE_KPTC_PUBLIC_AVAILABILITY_URL`も使えますが、同一ホストの相対URLへの自動補完は廃止し、未設定なら案内を表示します。URL変更だけなら再ビルド不要です。

## 一般モードと管理者モード

renkonで3桁のユーザーIDを設定し、発行された専用リンクを開くと、ログイン画面を表示せず一般モードの予定表が開きます。一般モードでは予定の閲覧・追加・編集・移動・コピー・削除ができます。画面内の「管理者モード」から管理者パスワードを入力すると、ユーザー・試験室・予定種別の管理機能が追加されます。管理者モードから一般モードへはパスワードなしで戻せます。

連携確認用の`renkon`は、入力IDから`user_xxx`を作成し、PHPの`openssl_encrypt`で`AES-256-CBC`暗号化します。毎回ランダムな16バイトIVを生成し、`Base64(IV＋暗号文)`を`?token=...`としてoriginへ渡します。originは先頭16バイトをIVとして復号し、結果が`user_`＋半角数字3桁に完全一致する場合だけ許可します。不正な画面・API要求には`403 Forbidden`を返します。旧ECBトークンと旧セッションは受け付けません。カレンダーは従来どおり独立した公開リンクです。

トークン鍵は、固定部分の末尾へPHPの`gmdate('Ymd')`で取得したUTC当日の8桁日付を付け、`hash('sha256', 固定部分 . YYYYmmdd, true)`で32バイト化します。既定の固定部分は`SecretKey`なので、2026年9月8日（UTC）の元文字列は`SecretKey20260908`です。renkon側とorigin側の`KPTC_PORTAL_TOKEN_KEY`には同じ固定部分を設定します。従来値`SecretKey999`は移行互換として`SecretKey`へ読み替えます。スケジューラURLはrenkon側の`KPTC_RENKON_SCHEDULER_URL`で変更できます。`config.js`は公開カレンダーURLだけを管理します。本番では既存社内システムにrenkonの`open-scheduler.php`相当処理を組み込み、ネットワーク制限も併用してください。

初回の管理者パスワードは、内部サーバーの公開フォルダで次を実行して設定します。入力したパスワードはハッシュ化され、内部SQLiteに保存されます。

```bash
php manage-auth-user-cli.php set-admin-mode-password
```

8〜128文字のパスワードを設定してください。設定後は管理者モード画面内から変更できます。確認を5回連続で誤ると、同じセッションからの切り替えを60秒間停止します。

旧版のアカウント情報は操作記録との互換性のため内部DBに保持されます。通常運用で利用者がアカウントを選択する操作はありません。

```bash
php manage-auth-user-cli.php list
```

重要: 一般モードでも予定を編集できます。UTC日付で鍵が毎日変わるため、前日の鍵で作ったトークンは復号できません。ただしCBC形式自体は改ざん検出・発行時刻の検証・一度限りの使用・本人確認を提供しません。UTC 00:00をまたいだ未使用トークンも無効になります。既定の固定部分を本番の秘密として使わず、十分に長いランダム値と、リバースプロキシ、VPNまたは社内ネットワーク制限を併用してください。

## JSONからの予定一括登録

内部ユーザーIDは電気通信係`e001`〜、試験室`t001`〜の自動採番です。旧版DBは初回アクセス時に退避してから関連予定・アカウントも一括移行します。IDの自由編集はできません。[内部ID体系](docs/KPTC_Scheduler_内部ID体系.md)を参照してください。

既存アプリの`.sch`・`.dtl`を変換する場合は、`02_release/converter/KPTC_既存データJSON変換ツール.html`をPCのブラウザで開きます。ユーザー別・月別のファイルを一括読込し、ツール上で登録先ユーザーを指定して予定JSONを保存できます。予定種別は指定6種を保持し、それ以外を「その他」へ自動変換します。HTML1個のオフライン独立ツールで、スケジューラへの送信や自動登録は行いません。[使い方](docs/KPTC_既存データJSON変換ツール_使い方.md)を参照してください。

管理者モードの「予定登録（JSON）」で、内容確認後に予定だけを現在のDBへ一括追加できます。既存予定やユーザー・認証設定は上書きしません。最大1MiB・5000件で、過去・未来の予定を扱います。不正な予定があれば全件中止し、同じID・同じ内容の再取込は重複登録しません。ファイル形式と操作方法は[JSON予定取込](docs/KPTC_Scheduler_JSON予定取込.md)を参照してください。

## スケジューラの祝日CSV取込

管理者モードの「ユーザー・設定」→「祝日登録（CSV）」で、内閣府公式の `syukujitsu.csv` を選択し、内容確認後に未登録の日付だけを追加できます。CP932とUTF-8（BOM付きも可）、最大1MiB・10000件に対応します。同じ日付・同じ名称は除外し、名称が異なる場合は警告して既存の名称を維持します。不正な行が1件でもあれば全件を中止します。確認から15分を過ぎた場合、CSVを変更した場合、他の管理者が追加した場合は再確認が必要です。

初期データは内閣府公式CSV（2026年11月28日取得）に基づく1955〜2027年の1067件です。出典URLと元CSVのSHA-256は `holidays-initial.json` に保持します。実行時はDBと同じ非公開永続領域の `holidays.json` へ初回だけ配置し、更新・再ビルドで既存JSONを上書きしません。Docker標準は `/var/lib/kptc-scheduler/holidays.json` です。独自配置では任意の環境変数 `KPTC_SCHEDULER_HOLIDAYS_JSON` に非公開領域の絶対パスを指定できます。公開URLへ直接配置しません。

日・週・月表示はサーバーから取得した祝日一覧を使います。追加直後は操作中の画面へ反映され、他の端末は再読み込みで取得します。追加時と5分ごとに公開用`public-holidays.json`も出力し、配信担当がTamanegiへ送信します。公開側も同じ祝日を使い、画面の固定祝日一覧は廃止しました。ファイルにない将来年の自動計算、訂正・削除UIは含みません。

祝日JSONは予定DBと別のファイルで、日次の予定バックアップJSONには含めません。環境保全時は `holidays.json` も別途バックアップしてください。壊れた運用JSONを自動で初期データに戻さずエラーとし、管理者が正常な退避ファイルから復旧します。

出典：[内閣府「国民の祝日」](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html)／[公式CSV](https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv)。検証：`cd 01_source && pnpm run test:holidays`、`pnpm run test:http`。

## 毎日22時の最新JSONバックアップ

`backup-scheduler-cli.php`は日本時間の当日以降に終了する予定を、未来側の上限なしで保存します。開始が過去でも当日以降まで継続する予定は含めます。ユーザー・試験室・予定種別・互換用アカウント・管理者パスワードのハッシュも含み、過去に終了した予定と操作履歴は含めません。本番DBの予定は削除しません。

- さくらの保存先: `/home/apfelrunner/GW/backups/scheduler-latest.json`
- Ubuntuの保存先例: `/var/lib/kptc-scheduler/backups/scheduler-latest.json`
- 変更する場合: 内部設定の`KPTC_SCHEDULER_BACKUP_JSON`に絶対パスを指定
- 未設定の場合: 内部DBの隣の`backups/scheduler-latest.json`

元DBを読み取り専用のトランザクションで検査し、JSONを一時ファイルへ書き込み、読み戻し・SHA-256確認・一時SQLiteへの復元試験に成功した後だけ最新版を原子的に置き換えます。DB破損・必須項目の欠落などで失敗した場合は直前の正常JSONを保持し、非0の終了コードとエラーログを返します。保存ファイルは所有者のみ読み書き可能（600）、新規保存フォルダは700です。正常終了後に世代別ファイルは残りません。並行実行防止用の`.lock`は必要なファイルです。

```bash
php backup-scheduler-cli.php
php restore-scheduler-cli.php /非公開保存先/scheduler-latest.json /非公開保存先/restored.sqlite
```

復元処理は未使用のファイル名にだけ新しいDBを作ります。本番DBへ自動で上書き・切替はしません。管理者は復元したDBを確認してから、利用を止めた状態で内部設定のDBパスを新しいDBへ切り替えてください。既存ブラウザのセッションも終了させ、renkonから入り直してください。公開JSONの更新世代が復元DBより先へ進んでいる場合は、管理者が世代番号の整合を取ってから公開送信を再開してください。過去の予定・操作履歴は復元されません。

さくらでは既存の送信・監視cronを維持して次を追加します（サーバー時刻が日本時間であることを確認）。

```cron
0 22 * * * /usr/local/bin/php /home/apfelrunner/www/GW/Scheduler/backup-scheduler-cli.php >/home/apfelrunner/GW/scheduler-backup.log 2>&1
```

Ubuntu 24.04では`01_source/deploy/kptc-scheduler-backup.service`と`.timer`を`/etc/systemd/system/`へ置き、配置パス・実行ユーザー・環境設定パスを確認後、`systemctl enable --now kptc-scheduler-backup.timer`で有効化します。実行時刻は明示的に`Asia/Tokyo`の22時、停止中の取り逃しは起動後に実行します。ログは`journalctl -u kptc-scheduler-backup.service`で確認できます。

注意: このJSONは公開カレンダー用JSONとは別です。機密情報を含むためWeb公開領域・GitHubへ置かないでください。環境設定や共通鍵・画像は含まれません。最新版のみのため誤削除が正常なデータとして翌日保存された場合は戻せず、同一サーバー全体の故障にも対応できません。通常の整合性チェックで検出できない意味上のデータ破損もあり、完全な検知を保証するものではありません。メール通知・別サーバーへの複製は現時点では含みません。

検証: `cd 01_source && pnpm run test:backup`（PHPのSQLite3・PDO SQLite拡張が必要）。

## 共有APIの処理

`01_source/origin/shared/public/api.php` が内部の共有データ、一般／管理者モード、操作履歴、変更取り消しを提供します。予定を保存・削除・取り消した後、試験室3室の当月を含む3か月分を公開可能な空き状態へ変換し、`01_source/origin/shared/public/availability-publisher.php` が公開JSON専用出力領域へ保存します。連携に失敗しても予定の保存は取り消さず、内部DBへ再送待ち、連続失敗回数、最終試行・成功日時、エラー概要を記録します。

公開画面は`./data/public-availability.json`と`./data/public-holidays.json`を取得して描画します。内部API・SQLiteに接続せず、PHP受信API・共有HMAC秘密値は不要です。祝日JSONは日付・名称・収録年・revision・生成日時だけを含み、内部JSONの出典メタ情報や保存先は公開しません。

- `kptc-scheduler-data`：内部SQLiteと非公開バックアップ。
- `kptc-outbox`：公開JSONの生成先。配信担当は読取り専用。
- `kptc-publish-status`：配信担当が書く監視結果。内部画面は読取り専用。
- `kptc-calendar-static-data`：localの公開JSON。Calendarは読取り専用。

`01_source/publisher/delivery.py`はSQLiteをマウントしない専用コンテナです。標準の`sftp`で専用アカウントからTamanegiへ送信し、鍵は配信担当だけへread-onlyで渡します。ホスト鍵確認・シェルと中継の禁止・接続元制限が必要です。空き状況は128KiB、祝日は1MiBを上限に、両方の許可項目・形式・生成鮮度と祝日の内容確認値を検証後、一時転送・renameします。2ファイル全体の切替は不可分ではありません。両方成功時だけ配信成功を記録します。localは既存デモ互換専用です。

予定保存時・祝日CSV追加時と5分ごとのCLIで公開JSONを生成し、配信担当が30秒ごとに再試行します。`queued:true`は生成、`ok:true`は両ファイルの配信成功です。内部監視はDB版番号・祝日revision・鮮度を照合。CalendarのhealthzはWebプロセスだけです。画面は60秒ごとに両JSONを取得・検証後に更新し、片方の取得失敗時は正常な旧表示と注意を残します。初回失敗や表示年の祝日未収録を空きとして扱いません。

構築・旧版移行・Tamanegiへの分離は[HTML手順書](docs/KPTC_Scheduler_Docker構築手順書.html)を参照してください。Schedulerは`docker/origin/Scheduler/scheduler.env.example`、配信担当は`docker/publisher/publisher.env.example`からenvを作成します。既存envを例で上書きしません。

将来、組織の認証基盤が確定した場合に差し替える項目:

- OIDC／LDAP等の組織アカウント認証
- 組織側のグループ／メンバー／権限連携

## さくらインターネットへの配置

さくら共有サーバーではDocker・Pythonを使わず、非公開領域の`01_source/publisher/delivery-local-cli.php`を定期実行して静的CalendarへJSONを配信します。PHPは内部処理だけに使用し、公開Calendarフォルダには置きません。通常のUbuntu構成はPython配信コンテナを使用します。

共有サーバーのPHP配信処理には`KPTC_AVAILABILITY_SOURCE_JSON`（非公開の生成先）、`KPTC_AVAILABILITY_LOCAL_JSON`（公開先）、`KPTC_AVAILABILITY_STATUS_JSON`（非公開の結果）を絶対パスで渡し、引数に内部側の`availability-contract.php`のパスを指定します。生成5分・配信1分・監視10分の定期実行を使います。スケジューラのSQLiteと毎日22時のバックアップは既存の非公開領域を引き継ぎます。

従来の公開URL：
- 内部：`https://apfelrunner.sakura.ne.jp/GW/Scheduler/`
- 外部：`https://apfelrunner.sakura.ne.jp/GW/Calendar/`

静的画面の部屋切替IDは`t001`等です。旧`?room=m6`・`?room=m7`・`?room=m8`は既存画像との対応で読み替えます。JSON取得先は`data/public-availability.json`です。

### 試験室を追加する場合

公開画面の試験室一覧は、`01_source/origin/shared/public/availability-room-config.php`の`kptc_public_room_keys()`に登録した「試験室」から生成します。初期3室は旧キーと`legacyId`で照合し、画像名を維持します。新しい試験室は管理画面で追加し、同関数へ新ID（例：`t004`）を追記して、Calendarへ対応する画像（例：`t004.png`）を配置すると公開できます。静的コンテナは画像追加後に再ビルドします。許可リストにない試験室は公開しません。

既存3室の公開名称・説明は`01_source/origin/shared/public/availability-room-config.php`で上書きしています。スケジューラー上の名称と公開名称を変える場合だけ、この設定を変更してください。画像が未配置の場合は、試験室名の先頭2文字を代替表示します。
