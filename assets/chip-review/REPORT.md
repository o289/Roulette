# チップ3D化 検証報告

> この文書は、以前の版の記録です。人の色の6色、額面なし、GLB の容量や材質、性能の数値は、その版のものです。Issue #231 で、色は金額だけで決まる7額面になり、モデルと確認画像は作り直しています。

## 概要

プロジェクト内の既存 wheel／board／table／chips 4デモに、チップモデルとプレビューを統合した。GLBはコイン展示・卓・BET盤面で使用し、wheelデモは引き続き独立している。BETの採点、残高管理、ネットワーク連携など既存にない本番機能は追加していない。

## 基準画像・参照資料

- [`コインズ完成図.png`](../コインズ完成図.png)：CASINO、金王冠、月桂樹と結び、面と側面が連続する象牙意匠。赤・青・緑・黒・金・紫の6色。額面は採用しない。
- [コイン識別.png](../../コイン識別.png)：額面なしで色・意匠を識別する基準。
- [BET時コイン表示イメージ.png](../../BET時コイン表示イメージ.png)：BET選択位置に1枚を置くプレビューの基準。
- [Paulson公式資料（p.2）](https://pub-mediabox-storage.rxweb-prd.com/exhibitor/document/exh-537a071b-86d4-4bca-8c17-4381b211fa93/31396ad9-95be-40df-8e94-67b748ce1471.pdf#page=2)：39 mm径・3.3 mm厚、クレイ圧縮成形とエッジ色材の参考。
- [Matsuiチップカタログ（p.20）](https://www.matsui-gaming.co.jp/wp/wp-content/uploads/catalogue/chip_catalogue.pdf#page=20)：面から側面へ連続するインレイの参考。
- [TCS John Huxley / Matsui chips](https://tcsjohnhuxley.com/product/matsui-chips/)：金調デカールの参考。

## モデル仕様と外観評価

- GLB: 302,412 bytes、8,868 triangles、4材質・5プリミティブ。モデル寸法は直径39 mm・厚さ3.3 mm、円周96分割、閉じた断面。
- 両面に金線レリーフ、金環半径15.1 mm、外周に8つの白セクター。
- PBR normal／roughness PNGを使用し、面と胴の色を6色に変更できる。金属部分は金色PMREM反射を使う。
- 参照完成図の冠・葉・結び目は線描へ近似している。鏡面の出方、擦れ、文字輪郭には差があり、額面はない。裏面は表面と同じ意匠で補完した。

直径39 mm・厚さ3.3 mmはPaulson資料の公称値を参考に設定したモデル設計寸法であり、実物チップを計測した値ではない。金環半径15.1 mm、96周分割、閉じた断面、8つの白セクターは生成モデルの構成仕様で、参照メーカー資料の寸法値ではない。

## ブラウザ画像比較

![変更前後のチップ比較（中央部を同じサイズでクロップ）](browser/chips-before-after-contact.jpg)

- [変更前のチップ展示](browser/before-chips.jpg) / [変更後のチップ展示](browser/after-chips.jpg)
- [変更前のBET盤面](browser/before-board-bet.jpg)
- [変更後：ストレート17（35:1）](browser/after-board-straight.jpg)、[スプリット17/20（17:1）](browser/after-board-split.jpg)、[コーナー16/17/19/20（8:1）](browser/after-board-corner.jpg)
- [変更前の斜め卓](browser/before-table-oblique.jpg) / [変更後](browser/after-table-oblique.jpg)
- [変更前の真上卓](browser/before-table-top.jpg) / [変更後](browser/after-table-top.jpg)

変更前の卓画像2枚は、ブラウザviewportが2631×12607 px相当へ縦伸びしていた不備を記録している。変更後はキャンバス寸法を固定し、既存視点で撮影した。変更前後のチップ展示は同じブラウザ表示構図で撮影し、比較画像では中央の展示領域を同寸法にクロップして並べた。

## 性能実測

環境はMacBook Air M2 / 16 GB、Chrome、WebGL、DPR 2、解像度3,304×1,100。専用ベンチマークで動的影をOFF（通常デモではON）にし、列あたり最大10枚の表示条件で計測した。FPSとp95 frame timeはベンチ画面の直近最大120フレームから算出した。

|  枚数 |  FPS | p95 frame time (ms) | draw calls (ground含む) | triangles |
| ----: | ---: | ------------------: | ----------------------: | --------: |
|     1 | 60.0 |                17.4 |                       6 |     8,870 |
|    50 | 60.0 |                17.4 |                       6 |   443,402 |
|   100 | 60.0 |                17.4 |                       6 |   886,802 |
|   500 | 60.0 |                17.2 |                       6 | 4,434,002 |
| 1,000 | 56.8 |                33.5 |                       6 | 8,868,002 |

1000枚条件ではFPS 56.8、p95 33.5 msとなり、60 FPSを維持できなかった。これは専用ベンチマークでの描画測定であり、実ゲーム内で1000枚を同時表示して測った値ではない。

## 診断・操作確認

- TypeScript型検査、盤面診断、チップ診断、物理診断を通過。
- 30／60／144 FPS条件の各50回、60 FPS連続50回、並行Worldの診断を通過。
- Chrome操作では初期4枚で13.2 mm、赤1枚と青1枚を追加して計6枚で19.8 mm、1回undo後5枚で16.5 mm、clear後0枚で0.0 mmを確認。積層ピッチは3.3 mmで、総高さは3.3 mm×枚数。位置の微小変位は±0.5 mm以内、回転ずれは±0.045 rad以内（既存chipPoseの範囲）。
- 盤面表示はストレート17 35:1、スプリット17/20 17:1、コーナー16/17/19/20 8:1。

## 実装・再現資料

- 確定GLBのSHA-256: `7746b6208c424dcb715cf7315c7e65328f03e2ce071fb7d75372cdae5b9a9122`。Python 3.13.9／bpy 5.3.0でGLBを再生成し、`--renders none` と `--renders all` の両モードを実行。両モードのGLBは同一SHA-256。
- 再生成はBlenderアプリではなくbpyを含むPythonから実行する。準備済み環境では `/tmp/roulette-bpy313/bin/python scripts/chip-model/build.py --renders none`、レビュー画像も再生成する場合は引数を `--renders all` にする。環境の用意方法は [`README.md`](README.md) を参照。
- 生成元: [`scripts/chip-model/build.py`](../../scripts/chip-model/build.py)、[`requirements.txt`](../../scripts/chip-model/requirements.txt)。Blender作業ファイル: [`chips.blend`](chips.blend)。
- PBR画像は [`textures/chip_normal.png`](textures/chip_normal.png) と [`textures/chip_roughness.png`](textures/chip_roughness.png)。
- レンダー画像：

| 用途                         | 画像                                                                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| チップ上面・下面・側面・斜め | [`single_top.png`](renders/single_top.png)、[`single_bottom.png`](renders/single_bottom.png)、[`single_side.png`](renders/single_side.png)、[`single_oblique.png`](renders/single_oblique.png) |
| 紋章・側面の接写             | [`crest_closeup.png`](renders/crest_closeup.png)、[`edge_closeup.png`](renders/edge_closeup.png)                                                                                               |
| 同色スタック                 | [`stacks_single_top.png`](renders/stacks_single_top.png)、[`stacks_single_oblique.png`](renders/stacks_single_oblique.png)、[`stacks_single_side.png`](renders/stacks_single_side.png)         |
| 混色スタック                 | [`stacks_mixed_top.png`](renders/stacks_mixed_top.png)、[`stacks_mixed_oblique.png`](renders/stacks_mixed_oblique.png)、[`stacks_mixed_side.png`](renders/stacks_mixed_side.png)               |

- 統合時の変更対象: `src/game/scene/chip-scene.ts`、`src/game/board/board-scene.ts`、`src/game/scene/table-scene.ts`、`src/main.tsx`、`src/styles/style.css`、追加の `chip-benchmark*.ts(x)`。
- ブラウザ画像、参照画像、生成・再現資料は本プロジェクト内に保存。

## 適用範囲と限界

対象は既存4デモ間の統合およびチップの視覚的プレビューである。実際の賭け処理や残高管理などを提供するものではない。実物と完全に同じ印刷・表面摩耗・微細なレリーフを再現したモデルではなく、完成図の図案をブラウザ表示向けに近似している。
