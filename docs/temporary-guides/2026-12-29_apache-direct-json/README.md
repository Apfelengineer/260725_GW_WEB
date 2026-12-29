# Apache直接配置の公開JSON保存先移行

2026年12月29日の一時対応資料です。

- [移行手順書（HTML）](KPTC_Scheduler_Apache_JSON保存先移行手順書.html)
- [前提と省略する作業・リスク](KPTC_Scheduler_Apache_JSON保存先移行手順書.html#minimal)（文書版1.2）
- [一時対応資料一覧](../README.md)
- [Tamanegiの構築条件](../../KPTC_Scheduler_Tamanegi構築手順書.html#apache-direct)
- [設定例](../../../01_source/deploy/tamanegi-apache/README.md)

## 事象と判断

Origin（Docker）からのSFTP転送は利用者が成功を確認しました。その後、公開CalendarのJSON取得で401・Basic認証要求が発生し、同一オリジンの認証情報を利用する画面へ修正（97befa0）。実環境へ画面を置き換えた後は両JSONが404となりました。

利用者への確認により、TamanegiはDockerではなく既存Apacheへ直接配置し、公開URLは`https://www.kptc.jp/Calendar/`、HTMLは`/var/www/html/Calendar/`、SFTP保存先は従来の`/srv/kptc-calendar/data`であることが判明しました。保存先とHTTP公開先の不一致を解消するため、Calendar内のdataへ直接受信する方式へ変更します。実サーバーのApache設定全体を直接確認したわけではなく、適用後に経路と認証を検証します。

## 変更内容

- SFTP隔離ルートを`/var/www/html/Calendar`へ変更。Originの指定は`/data`を維持し、実保存先を`/var/www/html/Calendar/data`とする。
- HTML・JS・画像とdataを同じ専用公開フォルダ内に置き、コピー・リンク・bind mount・JSON用Aliasを追加しない。
- Basic認証は画面・公開2JSONで維持。dataの`.htaccess`を無効化し、公開2JSON以外・PHP・一時ファイル・POSTを拒否するApache設定例を追加。
- SFTP利用者の書込をdataへ限定し、親階層・静的ファイル・鍵・認証元を保護する。既存管理者SSH・他サイトを維持。
- Docker構成の設定例は別方式として残し、既存さくら環境やOriginの送信コード・公開JSON形式を変更しない。

## 確認状況

一時手順書はSFTPの隔離ルートとJSON保存先の変更に限定しました。既存のApache・Basic認証・公開制限を維持することを前提に、保存先の権限、SSH設定反映、Originからの再送と表示確認を記載しています。詳細な退避・切戻し手順は省き、退避しない場合の復旧リスクを明記しました。公開制限の設定例と一般の構築条件は上記リンク先に分離しています。予定DBの削除やOriginの再ビルドは不要です。

ローカルApacheで、Basic未認証401、認証後の公開2JSONの200・内容一致、他ファイルとPOSTの拒否、受信した`.htaccess`が採用されないことを実通信で確認しました。これは仮の認証情報と一時領域を使用した検証です。

**実環境への設定適用・新保存先での再送・公開表示は確認待ちです。** Linuxの実ユーザーを使ったchrootと既存VirtualHost／プロキシの適用順序は、管理者が現地で検証します。確認結果を得たら、この記録と一覧へ追記します。秘密鍵・パスワード・env・未加工の機密ログは保存しません。
