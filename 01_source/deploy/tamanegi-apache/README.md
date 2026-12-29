# Tamanegi：Apache直接配置用の設定例

OriginはDocker、Tamanegiは既存Apacheへ直接配置する構成です。Docker用の`compose.tamanegi.yaml`・`docker/tamanegi/60-kptc-upload.conf.example`と混在させません。

| 項目 | 値 |
|---|---|
| 公開URL | `https://www.kptc.jp/Calendar/` |
| HTML・JS・CSS・画像 | `/var/www/html/Calendar/` |
| 公開2JSON | `/var/www/html/Calendar/data/` |
| SFTP隔離ルート | `/var/www/html/Calendar` |
| Originの送信先指定 | `KPTC_AVAILABILITY_SFTP_DIRECTORY=/data`（変更不要） |

## ファイル

- `60-kptc-upload.conf.example`：Tamanegiの既存SFTP専用ユーザー用設定の置換例。利用者名・公開鍵登録先は実環境で確認します。
- `calendar-auth.conf.example`：既存Basic認証を主設定へ引き継ぐひな形。認証元の実パスへの編集が必須です。パスワードそのものは記載しません。
- `calendar-directory.conf.example`：対象VirtualHostから読み込むCalendar専用設定。公開2JSONのみ許可し、受信フォルダの`.htaccess`・PHP等を配信・実行させません。

## 適用条件

1. 管理者が既存のBasic認証・VirtualHost・`.htaccess`・プロキシ設定を確認し、退避すること。無編集で有効化しません。
2. 隔離ルートと上位フォルダをrootが管理し、他の利用者が書き込めないこと。他サイトのため変更できない場合は作業を止めます。
3. SFTP受信ユーザーが書けるのは`data`だけとし、HTML・JS・認証設定の書込は認めないこと。パスワードファイル・秘密鍵・内部DBは公開領域の外に置くこと。
4. 既存`.htaccess`に必要なルールがある場合、`AllowOverride None`へ変更する前に対象サイトの主設定へ移し、認証を切らさないこと。
5. 2つの設定ファイルを準備後、対象VirtualHostの中で`Include /etc/apache2/kptc-calendar-directory.conf`を追加すること。Alias・リンク・bind mount・二重保存は不要です。
6. 適用前に`apache2ctl configtest`と`sshd -t`を行い、反映後に別の管理者SSH接続・HTTPの未認証401／認証後200・他ファイル拒否を確認すること。既存のLocation等が認可を上書きしないことも確認します。

新設の同時配置案の適用手順は、[一時移行手順書](../../../docs/temporary-guides/2026-12-29_apache-direct-json/KPTC_Scheduler_Apache_JSON保存先移行手順書.html)を参照してください。一般の構築条件は[全体構築手順書](../../../docs/KPTC_Scheduler_Docker構築手順書.html)、[Tamanegi専用手順書](../../../docs/KPTC_Scheduler_Tamanegi構築手順書.html)を参照します。

この設定例を追加しただけでは実サーバーの保存先は変わりません。サーバー管理者による設定の適用が必要です。
