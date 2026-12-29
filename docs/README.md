# システム資料一覧

通常の構築・運用では、以下の恒久マニュアルを参照してください。一時対応の手順や障害履歴は、別フォルダに分けて保管します。

現行構成はOriginがDocker、TamanegiがDockerを使用しないApache直接配置です。Originの構築・更新は全体構築手順書、公開側の配置・SFTP・Apache設定はTamanegi専用手順書、日常操作・予定JSONの作成は取扱説明書を参照してください。

## 恒久マニュアル

- [取扱説明書](KPTC_Scheduler_取扱説明書.html)
- [要件定義書](KPTC_Scheduler_要件定義書.html)
- [外部設計書](KPTC_Scheduler_外部設計書.html)
- [内部設計書](KPTC_Scheduler_内部設計書.html)
- [プログラム設計書](KPTC_Scheduler_プログラム設計書.html)
- [全体構築手順書](KPTC_Scheduler_Docker構築手順書.html)
- [Tamanegi専用構築手順書](KPTC_Scheduler_Tamanegi構築手順書.html)

## 補足資料・記入例

- [JSON予定取込](KPTC_Scheduler_JSON予定取込.md)
- [内部ID体系](KPTC_Scheduler_内部ID体系.md)
- [既存データJSON変換ツールの使い方](KPTC_既存データJSON変換ツール_使い方.md)
- [既存スケジューラの変換仕様メモ](既存スケジューラ_変換仕様メモ.md)
- [予定取込JSONの記入例](examples/schedules-import-example.json)

## 一時対応資料・障害履歴

[一時対応資料・障害履歴の一覧](temporary-guides/README.md)

一時対応資料は、特定の時点・環境に対する作業記録です。対応後も履歴として保管しますが、常に最新版へ更新する通常マニュアルとは区別します。
