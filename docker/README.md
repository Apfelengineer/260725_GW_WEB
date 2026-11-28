# KPTC Docker構成の簡易参考

詳細は[HTML構築手順書](../docs/KPTC_Scheduler_Docker構築手順書.html)。正式構成は別サーバーです。

| 設置先 | 構成定義 | 完成物 |
|---|---|---|
| Origin | `compose.origin-split.yaml` | `02_release/origin/Scheduler`、配信担当 |
| Tamanegi | `compose.tamanegi.yaml` | `02_release/tamanegi/Calendar`のみ |

OriginはPHP 8.4＋Apache・内部SQLite・非公開の祝日JSONと、Python＋OpenSSHの配信担当を動かします。配信担当には公開専用outboxだけを渡し、SQLiteは渡しません。Tamanegiは静的Nginxで、PHP・SQLite・秘密鍵なし。受信した公開2ファイルを読取り専用で参照します。

## 接続設定

Originの`/etc/kptc/scheduler.env`で公開リンクをTamanegiの実URLへ設定。`/etc/kptc/publisher.env`はSFTPホスト・ポート・専用ユーザー・`/data`を設定します。`/etc/kptc/sftp`に専用秘密鍵と検証済みknown_hostsを準備し、UID1000・権限600。Tamanegiでは`/srv/kptc-calendar/data`だけを書込み可能にした隔離SFTP利用者を用意します。具体的コマンドと通信制限はHTMLの5章。

Originの`.env`は`KPTC_ORIGIN_BIND_ADDRESS`、Tamanegiの`.env`は`KPTC_CALENDAR_BIND_ADDRESS`を実際の内部IPへ設定します。別ホストのプロキシから接続する場合、127.0.0.1を指定しません。ブラウザがHTTPのOriginルートならCookie Path `/`・Secure `0`、HTTPS `/Scheduler/`なら同パス・Secure `1`。

## 起動・確認

```bash
# Originで実行（env・SFTP準備済み）
sudo docker compose -f compose.origin-split.yaml up -d --build
sudo docker exec --user www-data kptc-scheduler php /var/www/html/publish-availability-cli.php
sudo docker compose -f compose.origin-split.yaml exec kptc-publisher python /opt/kptc/delivery.py --once
sudo docker exec --user www-data kptc-scheduler php /var/www/html/monitor-availability-cli.php

# Tamanegiの別端末で実行
sudo docker compose -f compose.tamanegi.yaml up -d --build
```

公開パスは`/Calendar/data/public-availability.json`と`/Calendar/data/public-holidays.json`。管理者の既設プロキシで接頭辞を除いて各コンテナへ転送し、両JSONをキャッシュしません。healthyだけではデータの正常性を判断できません。

## 保持領域

- `kptc-scheduler-data`：Origin専用のDB・バックアップ・内部`holidays.json`。
- `kptc-outbox`：公開空き状況・祝日の生成先。配信担当は読取り専用。
- `kptc-publish-status`：配信担当が書き、Schedulerが読む監視結果。
- Tamanegiの`/srv/kptc-calendar/data`：公開2JSONの受信先。Calendarは読取り専用。

祝日CSV追加時と5分ごとに生成、標準30秒で配信確認、画面は60秒で両JSONを再取得します。片方が欠ける場合は配信成功扱いにしません。2ファイルのrename全体は不可分ではないため、画面側も両方の取得・検証が成功した場合だけ更新します。

旧`compose.origin-single.yaml`とlocal配信は既存さくらデモ・互換試験用です。正式な運用や新規構築では使用しません。旧方式からの切替はHTML9章、通常更新は10章を参照。`down -v`で永続データを削除しないでください。
