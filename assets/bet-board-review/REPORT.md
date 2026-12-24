# BET補助判定・最終検証報告

## 対象と確定仕様

本件は、欧州式シングルゼロのBET盤面でポインター位置から論理BETを判定し、架空チップの配置をセッション台帳に記録する盤面デモを対象とする。従来の盤面は選択状態の表示のみで、BET台帳を持たなかった。ホイール、盤面、テーブル、チップは従来どおり別々のデモであり、今回の台帳は盤面デモ内に置く。

現行実装の論理BET定義は157件。内訳は次のとおり。内部typeは11種類で、利用者向けの表示区分では通常スプリットと0スプリットをまとめるため15区分となる。「17系統」という数え方は採用しない。配当は賭け金を含まない純利益倍率で表示する。

| 定義                                |    件数 |
| ----------------------------------- | ------: |
| ストレート（0–36）                  |      37 |
| スプリット（通常57 + 0スプリット3） |      60 |
| ストリート                          |      12 |
| コーナー                            |      22 |
| シックスライン                      |      11 |
| ゼロトリオ                          |       2 |
| ファーストフォー                    |       1 |
| ダズン                              |       3 |
| コラム                              |       3 |
| アウトサイド                        |       6 |
| **合計**                            | **157** |

| BET                    | 対象                         | 純利益配当 |
| ---------------------- | ---------------------------- | ---------: |
| ストレート             | 1数字                        |       35:1 |
| スプリット             | 2数字                        |       17:1 |
| ストリート             | 3数字                        |       11:1 |
| コーナー               | 4数字                        |        8:1 |
| シックスライン         | 6数字                        |        5:1 |
| ダズン                 | 12数字                       |        2:1 |
| コラム                 | 12数字                       |        2:1 |
| アウトサイド           | 赤/黒、奇数/偶数、1–18/19–36 |        1:1 |
| ゼロを含むスプリット   | 0と隣接する1数字             |       17:1 |
| 0-1-2 または 0-2-3     | 3数字                        |       11:1 |
| ファーストフォー (0–3) | 0, 1, 2, 3                   |        8:1 |

配当表記は、Queensland Casino Gaming Rule Schedule 7 §8–9 の賭け種類・結果・配当の記述、およびCountry Club Tasmaniaの盤面図の表示（First Four 8:1、0-1-2/0-2-3 11:1、ゼロ単独35:1）に照らして整理した。ゼロはストレートおよびゼロを含む内側ベットの対象であり、通常のアウトサイドBETには含めない。

## 盤面配置の根拠

Queensland Casino Gaming Rule Schedule 7 §8–9 と Diagram 7.7 は、ストレート、スプリット、ストリート、コーナー、シックスライン、アウトサイドの定義と配置例を示す。Country Club Tasmania Roulette p.2 はFirst Fourおよびゼロ周辺の組合せを図示し、AMATIC Roulette Royal p.8 はアウトサイド領域とFirst Fourの交点付近のチップ配置例を示す。図版は本報告に転載せず、原典への参照リンクを以下に記載する。

- [Queensland Casino Gaming Rule — Schedule 7, §8–9 / Diagram 7.7 (PDF, p.198)](https://www.publications.qld.gov.au/ckan-publications-attachments-prod/resources/b3bf8085-db9e-404f-b468-0216027d00e8/casino-gaming-rule-qld-24-december-2025.pdf#page=198)
- [Country Club Tasmania Roulette — p.2](https://countryclubtasmania.com.au/wp-content/uploads/2025/05/MAR2-724-WP-CC_Roulette_HowToPlay-4pDL.pdf#page=2)
- [AMATIC Roulette Royal — p.8](https://www.grandx.com/fileadmin/grandx/pdf/games/en/roulette_royal.pdf#page=8)

## 採用する判定範囲

判定許容幅 `BOARD_HIT_TOLERANCE` は片側15論理単位。盤面テクスチャ3200×1400に対し実寸1.55×0.678mなので、15単位は約7.3mm、全幅約14.5mmに相当する。番号セルは200×210論理単位、コイン径は39mm。ストリートとシックスラインはプレイヤー側（盤面手前側、y=780の境界）にある配置点のみを採用する。実カジノの手順では反対側の外周に置く例もあるが、今回の盤面デモでは既存の同一BET位置からの移動距離が大きくなるため採用を見送る。外側BETの領域は0を含まず、0は専用のストレート中心および0隣接ベットで扱う。

専用の交点と境界領域を設けて各BETを識別する。同じ優先度の有効候補が重なる場合は、基準点までの距離が短い候補を選び、距離も同じならID順で決める。判定安定化は、直前候補が高優先または同優先で、現在の位置がその候補領域の外側6論理単位（約2.9mm）以内にあり、かつ別の有効候補がある場合だけ直前候補を保つ。より高優先の候補および有効候補がない位置には即時に切り替える。

## 検証結果

診断スクリプトでは、157件すべての一意ID、全領域の中央・四辺・外側、配当対象数と数字組合せを確認した。BET台帳の受付、不正ID、所有者分離、取消（undo）を含む診断もPASS。型検査、物理シミュレーション200回と並行Rapier初期化、チップ診断も通過した。

最終診断で、resolveを10,000回実行した平均は10.3µs、p95は12.5µs。157定義の診断はPASS。

Mac Chromeのネイティブ表示サイズ1710×952 CSS px（3420×1904 backing px、DPR 2）で実操作を確認した。赤チップを17へ置くと1枚、青チップを同じ位置へ置くと2枚、赤チップをコーナー16/17/19/20へ置くと3枚になった。空白領域および受付停止中の操作では3枚のまま、1枚取消後は2枚になった。ドラッグstart/move/dropをwindow captureにそろえた修正後の画面を証跡画像として保存する。

## 操作・変更点

- チップ色を選び、盤面へドラッグしてBETを確定する。候補をクリックして選択し、画面下部の配置ボタンから確定する操作にも対応する。
- 「受付停止」で新規BETをロックし、再開できる。台帳から1枚取消または全取消ができる。Escapeはドラッグのキャンセル。
- 「真上視点／斜め視点」と「全画面」でカメラ表示を切り替える。
- ドラッグ開始・移動・ドロップをwindow captureで処理し、チップをパレットから盤面へ移動した後も一連の操作として確定されるようにした。
- 720px以下の高さではタイトルとパレットを詰め、パレット下端を番号セル上端より上に置く。1280×720で確認し、タイトルとの間隔と番号列の操作領域を確保した。

この盤面ルートはBET候補判定とセッション内台帳を持つ。出目確定、精算、残高管理は実装していない。

## 最終ブラウザー確認

Mac ChatGPT in-app browser の真上視点で、1280×720 CSS px / DPR 2にて赤チップを17へドラッグし、BET枚数1、プレビューと確定結果がともに `straight:17` となることを確認した。アイドル時のFPS表示は60、ドラッグ中のサンプルは20だった。CSS修正後、MacネイティブChrome DevToolsでも1280×720 CSS px / DPR 2を再確認し、パレットが番号列の上に収まりタイトルも隠れず、FPS表示60だった。

同じin-app browserで1920×1080 CSS px / DPR 2の真上視点ではサファイアチップを17へ重ねて2枚、プレビューと確定結果が一致した（FPS表示60）。2560×1440 CSS px / DPR 2の斜め視点ではルージュを16/17/19/20のコーナーへ置いて3枚、プレビューと確定結果が一致した。描画バッファは5120×2880、FPS表示は50–53であり、このサイズでの60 FPSは確認していない。FPSは表示のサンプル値で、制御された前後比較ではない。

CSS・デバッグ表示・不成立ドロップ時のチップ非表示を反映した最終再確認は、in-app browserの1280×720 CSS px / DPR 2真上視点で実施した。ルージュ17は1枚となり、受付停止後のサファイア20は `reception/UI` で拒否され、台帳は1枚のまま、17上の既存赤チップだけが表示された。再開後、パレットが以前重なっていた数字15/18上端付近（画面座標556,182）へのドラッグは `split:15-18`、配当17:1、枚数2でプレビューと確定結果が一致した。開発表示で画面座標と論理盤面座標を別々に確認した。最終ドラッグ時のFPSサンプルは14–30、ネイティブChrome待機時は60。

ネイティブChromeでは1710×952 CSS px / DPR 2でルージュ17、サファイア17の重ね置き、コーナー16/17/19/20を確認。空白領域および受付停止中は枚数が増えず、1枚取消で1枚減った。全画面（1710×1073 CSS px / DPR 2）でも真上視点の重ね置きを確認し、全画面を正常に終了した。Safariの権限エラーにより検証できず、Windowsおよび他ブラウザーも未確認。ブラウザーズーム条件は個別に確認していない。

主要な追加・変更ファイルは `src/game/board/board-model.ts`、`src/game/state/board-bets.ts`、`src/game/board/board-texture.ts`、`src/game/board/board-scene.ts`、`src/game/board/board-app.tsx`、`src/styles/style.css`、`scripts/board-diagnostics.mjs`。起動と操作手順は[プロジェクトREADME](../../README.md#bet-board-input)を参照。

## 実機スクリーンショット

| 状態                   | 証跡                                                   |
| ---------------------- | ------------------------------------------------------ |
| BET前の盤面            | [before-board.jpg](before-board.jpg)                   |
| 赤・青を17へ重ねた台帳 | [after-mixed-bets.jpg](after-mixed-bets.jpg)           |
| 赤チップのストレート17 | [straight-17-red.jpg](straight-17-red.jpg)             |
| 青チップのストレート17 | [straight-17-blue.jpg](straight-17-blue.jpg)           |
| 赤チップの赤外側BET    | [outside-red-black-red.jpg](outside-red-black-red.jpg) |

## Chrome上のBET種別別スクリーンショット

以下は実Chromeで候補をクリックして撮影した画像。各画像ではBET枚数が0枚のままであることを確認した。通常の17へのドラッグ実績は[混色BET画像](after-mixed-bets.jpg)を参照。

| BET / 表示領域   | 確認配置                | 画像                                                         |
| ---------------- | ----------------------- | ------------------------------------------------------------ |
| スプリット       | 5/8                     | [split-5-8.jpg](screenshots/split-5-8.jpg)                   |
| ストリート       | 4/5/6                   | [street-4-5-6.jpg](screenshots/street-4-5-6.jpg)             |
| コーナー         | 4/5/7/8                 | [corner-4-5-7-8.jpg](screenshots/corner-4-5-7-8.jpg)         |
| シックスライン   | 4–9                     | [six-line-4-9.jpg](screenshots/six-line-4-9.jpg)             |
| ストレート       | 0                       | [straight-zero.jpg](screenshots/straight-zero.jpg)           |
| 0スプリット      | 0/2                     | [zero-split-0-2.jpg](screenshots/zero-split-0-2.jpg)         |
| ゼロトリオ       | 0/1/2                   | [zero-trio-0-1-2.jpg](screenshots/zero-trio-0-1-2.jpg)       |
| ファーストフォー | 0/1/2/3（正順配置）     | [first-four-0-1-2-3.jpg](screenshots/first-four-0-1-2-3.jpg) |
| ダズン           | 1st dozen               | [dozen-first.jpg](screenshots/dozen-first.jpg)               |
| コラム           | 中央列                  | [column-middle.jpg](screenshots/column-middle.jpg)           |
| アウトサイド     | 1–18                    | [outside-1-to-18.jpg](screenshots/outside-1-to-18.jpg)       |
| アウトサイド     | EVEN                    | [outside-even.jpg](screenshots/outside-even.jpg)             |
| アウトサイド     | BLACK                   | [outside-black.jpg](screenshots/outside-black.jpg)           |
| アウトサイド     | 赤（red）               | [実機の配置画像](outside-red-black-red.jpg)                  |
| アウトサイド     | ODD                     | [outside-odd.jpg](screenshots/outside-odd.jpg)               |
| アウトサイド     | 19–36                   | [outside-19-to-36.jpg](screenshots/outside-19-to-36.jpg)     |
| 判定プレビュー   | BET盤面の全領域を可視化 | [preview-debug.jpg](screenshots/preview-debug.jpg)           |
