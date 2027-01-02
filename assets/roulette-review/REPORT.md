# ルーレット再制作・検証報告

## 実物の基準

構造の基準には Cammegh Classic のシングルゼロ構成を選んだ。製品サイトでシングルゼロのローター、ダブルラジアス型の仕切り、天然木の化粧板、アーム付きタレット、複数のめっきが選択できることを確認した。完成図に色と材質が近い、ウォールナット瘤杢と金色の金具を使った公式カタログ掲載例を外観の主資料にした。

| 確認した箇所                                                             | 参照資料                                                                                                               |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 斜め上からの本体、木枠、仕切り、タレットの選択仕様                       | [Cammegh Classic 製品ページ](https://www.cammegh.com/our-products/roulette-wheels/classic/)                            |
| ウォールナット瘤杢と金めっきの掲載例、ポケットと数字リングの拡大         | [Cammegh 製品カタログ・Classic](https://www.cammegh.com/wp-content/uploads/2024/12/Brochure-2025.pdf#page=8)           |
| 真上に近い配置図、シングルゼロの仕切り、トラック材とデフレクターの選択例 | [Cammegh Wheel Designer](https://www.cammegh.com/configurator/)                                                        |
| 球の材質と18 mm・21 mmの製品径                                           | [Cammegh Accessories](https://www.cammegh.com/our-products/accessories/)                                               |
| ボール走行面とローターの構造資料                                         | [Cammegh によるルーレットの特許公開資料 US20060267274A1](https://patents.google.com/patent/US20060267274A1/en)         |
| 同社の別機種で確認できる外径の参考値                                     | [Cammegh 製品カタログ・Mercury 360 Mini](https://www.cammegh.com/wp-content/uploads/2024/12/Brochure-2025.pdf#page=22) |

Classic と同一構成の厳密な真上・真横の実写、製品図面、内部各部の実測値は確認できなかった。図面は同社の特許で一般的な部品の位置関係を読むために使用した。カタログの80 cmは Mercury 360の公表値。モデルの外径940 mmは外枠半径470 mmを採用した設計値(#251で変更。この文書の見た目、GLBの容量、診断の記録は変更前のモデルのもの)。走行面、ポケット、フレット、タレットの各寸法も造形上の推定値で、Classicの公称寸法として扱わない。球の直径18 mmはCammeghの公表サイズを採用した。

## 造形

| 部品                     | 造形と見え方                                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 外枠と台座               | 断面を一周させて頂点・面を生成。丸い肩、濃いウォールナット、金属の細い象嵌、黒い台座をそれぞれ造形              |
| 走行トラックと固定ボウル | ボールを保持する立ち上がりと、内周へ落ちる傾斜を別の断面メッシュで造形。トラックはGarniteを参考にした暗色仕上げ |
| デフレクター             | 8個の低い立体形状。木の斜面に沿う底面と、丸めた金属の稜線を設けた                                               |
| ローター                 | 固定ボウルと独立した木製の回転体。中心と外縁をつなぐ断面を作り、木目の向きが異なる8枚の化粧板をUVで表現         |
| 数字リング               | 37枚の傾斜プレート。書体の輪郭をメッシュ化し、既存の番号順・赤黒緑の定義を使用                                  |
| ポケット                 | 独立した37枚の凹面メッシュ。中心部と縁の高さを変え、内外の金属壁で球の収まる空間を作成                          |
| フレット                 | 両端が高く中央が低い断面を使い、厚みと丸めた稜線を造形                                                          |
| タレット                 | 支柱と飾りを回転体で作り、縦溝、4本のアーム、丸い握りを個別に造形                                               |
| ボール                   | 直径18 mmの滑らかな球体。象牙色の樹脂を参考に白系PBR材を設定し、独立して出力                                    |

木材の色、表面の細かな凹凸、粗さをそれぞれ1024 × 1024の画像として生成し、UVに沿って使用した。金属の反射には、明るさを持つ4つの面光源を再現したHDRの照明画像を使用した。光沢層はGLBの `KHR_materials_clearcoat` に出力した。

## 完成図と実物写真との比較

旧版ではポケットの奥行きが弱く、木と金属が強い光で似た色に見えていた。新版ではポケットの底とフレットで陰影が分かれ、外装、走行トラック、内側の回転盤が視覚的に独立した。初回の造形とブラウザ描画を確認後、木の色を落とし、木目を細かくし、数字を拡大した。カメラの高さと距離、照明の強さも調整した。

完成図の濃い木、金色の金具、深く見えるポケット、白いボールを取り入れた。数字は完成図の一部に重複が見えるため、実際のシングルゼロの順序と色を採用した。完成図に写るチップやBETボードは参照の背景で、比較画像は既存の単体ルーレット画面で撮影した。

実物のClassicを参照した暗色の走行面により、完成図よりも連続した黒い帯が目立つ。実物の化粧板の模様、タレットの細かな加工、照明の映り込みは写真ごとに異なり、見た目は再現モデルとしての近似。完成図は寄った構図で、ゲーム画面は見出しと操作ボタンを含むため、ホイール全体が収まる構図を採用した。

## 衝突形状と回転

描画はGLB、衝突計算はRapierの簡略メッシュと球で行う。固定ボウル、回転盤、ボールは個別に制御し、寸法定義をPythonとTypeScriptで共有した。トラック、デフレクター、ポケットの内外の壁、フレット、ボールの半径を描画に合わせた。仕上げ用の微小な面取りや溝は描画側に持たせた。発射処理、固定120 Hzの物理ステップ、CCD、ボールが落ち着いた位置から結果を決める処理は既存方式を使用した。

診断は200回すべて規定時間内に終了。停止時の球の中心は、回転軸から259.7〜284.7 mm、高さ29.7〜29.8 mmの範囲に入った。ポケット底の設計高21 mmと球半径9 mmを合計した30 mmに近い高さだった。診断ケースでは200回すべてがポケット内で終了した。四隅のごく細かな面取りとの接触、異なるブラウザ・端末での描画は今後の確認対象。

この段落は #251 の変更前の記録です(現在の台の幅は約3.0 m、ホイールの外径は940 mm)。

テーブルデモの設計値は2,500 × 1,430 mm、ホイールの割当径は830 mm。今回の描画外径は842 mmで、割当との差は12 mm。既存のテーブルとBETボードは個別デモのため同時表示による確認は未実施。設計上のアンカーを使って両方を載せる際は、ホイールとBETボードの接触位置を確認する余地がある。

## 使用環境と再生成

- macOS Apple Silicon、Python 3.13.9、bpy 5.3.0、NumPy 2.2.6。制作環境にCython 3.2.5とzstandard 0.25.0を使用した。 [bpy 5.3.0 配布ページ](https://pypi.org/project/bpy/5.3.0/)
- Pythonの仮想環境に `pip install` で導入。既存ブラウザ構成は TypeScript 7.0.2、Vite+ 1.7.0、React 19.2.6、Three.js 0.187.0、Rapier 0.21.0。
- プロジェクトのルートから `python scripts/roulette-model/build.py` でモデル、テクスチャ、画像を再生成できる。ブラウザは生成済みのGLBとHDRを読む。

## 動作確認と容量

| 対象         | 確認結果                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 本体GLB      | 4,024,892バイト（約3.84 MiB）、78,825三角形、埋め込みテクスチャ3枚                                                                                                  |
| ボールGLB    | 53,896バイト（約52.6 KiB）、2,208三角形                                                                                                                             |
| HDR環境      | 529,457バイト（約517 KiB）、512 × 256                                                                                                                               |
| GLBのパーツ  | 固定・回転・ボールのグループ、37ポケット、37フレット、37個の数字、8個のデフレクターを検査。数字と配色は既存の定義と照合                                             |
| 再生成       | レンダリング付きとモデルのみで個別に出力し、両方のパーツ数、三角形数、各パーツの外接寸法を照合                                                                      |
| Chrome       | スピン中表示、赤32への着地、結果カードと「もう一度」によるリセットを確認。BETボード、チップ、テーブルの既存プレビューも表示確認                                     |
| 描画性能     | Apple SiliconのMac、Chrome 158、描画領域3,214 × 1,555 pxで、約2秒窓の表示が待機中・スピン確認時に60.0 FPS。1フレーム34回の描画呼び出し、影を含め124,075三角形を描画 |
| 自動チェック | 型チェック、製品ビルド、物理200回と並行初期化、BETボード、チップが通過                                                                                              |

高画素密度の画面で、素材と影の設定が同じ部品の描画をまとめた。固定側と回転側の回転中心、GLBの編集用パーツ構成、三角形数は保持し、Chromeでの描画呼び出しを250回から34回に削減した。画面全体の描画負荷を下げるため、高画素密度のキャンバス解像度を調整した。描画バッファ3,840 × 1,858 pxでは約50 FPSだった。60 FPSは今回の端末と測定条件での値。

## #251 の変更前後の容量と三角形の数

上の表は #251 より前の記録です。#251 の前(`develop`)と後のGLBを、ファイルから数えた値は次のとおりです。

| GLB                           | 容量(前)        | 容量(後)        | 三角形(前) | 三角形(後) |
| ----------------------------- | --------------- | --------------- | ---------- | ---------- |
| `roulette-wheel.glb`          | 4,158,624バイト | 2,907,008バイト | 84,873     | 79,657     |
| `roulette-wheel-american.glb` | 4,185,336バイト | 2,920,988バイト | 85,137     | 79,929     |
| `roulette-wheel-jewelry.glb`  | 4,251,936バイト | 2,993,440バイト | 86,253     | 81,093     |
| `casino-table.glb`            | 1,631,928バイト | 1,630,536バイト | 16,348     | 16,348     |

## 成果物

| ファイル                                                                                                                                                            | 内容                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [roulette.blend](roulette.blend)                                                                                                                                    | 編集用モデル。全部品、マテリアル、レンダリング用の環境を収録                                               |
| [roulette-wheel.glb](../../public/roulette/roulette-wheel.glb) と [roulette-ball.glb](../../public/roulette/roulette-ball.glb)                                      | ブラウザ用本体と球                                                                                         |
| [salon.hdr](../../public/roulette/salon.hdr) と [textures](textures)                                                                                                | 環境照明と3種類の木目マップ                                                                                |
| [build.py](../../scripts/roulette-model/build.py)、[geometry.py](../../scripts/roulette-model/geometry.py)、[textures.py](../../scripts/roulette-model/textures.py) | bpyによる造形と再生成コード                                                                                |
| [requirements.txt](../../scripts/roulette-model/requirements.txt)                                                                                                   | 制作用のPythonパッケージ指定                                                                               |
| [変更前](browser-before.jpg)・[変更後](browser-after.jpg)・[着地時](browser-result.jpg)・[比較](comparison.jpg)                                                     | Chromeのキャンバスを既存UIから保存した画像と完成図との比較。比較用の画像では変更前後を同じ比率で切り出した |
| [真上](top.png)・[斜め上](three-quarter.png)・[側面](side.png)・[ローター](rotor.png)・[ポケット](pockets.png)・[トラック](track.png)・[断面](section.png)          | Blenderでの7つの確認画像。個別部品の確認画像は `parts/` に収録                                             |

既存の編集箇所は、描画とカメラの `src/game/scene/roulette-scene.ts`、読み込み状態を扱う `src/game/presentation/roulette-app.tsx`、衝突形状の `src/game/wheel/wheel-physics.ts`、再生成手順の `README.md`。新規に `src/game/wheel/roulette-model.ts` と `src/game/wheel/wheel-geometry.json` を追加した。ベットボードとチップの診断はそれぞれ通過した。ローカルのプロジェクトにGit管理情報が存在しないため、Gitへの登録は未実施。

## 次に精度を上げる場合

Classicの公称断面図や同じ構成の真横写真を入手できれば、外周の壁高とポケット断面を実測値に近づけられる。完成図との差を詰める場合は、実物の化粧板の撮影画像と、番号プレートの字形・間隔を確認できる近接写真を次の比較資料にする。

## Jewelry variant

Jewelry keeps the American 38-pocket order and inserts Ruby, Sapphire, Emerald, Amethyst, Topaz, and Onyx after 12, 15, 18, 21, 24, and 27. The editable GLB has 44 gold-backed gem pockets, each with a transparent RGBA facet decal from the generated atlas. Runtime scales the fixed wheel and rotor by 1.16; the ball stays at its original 18 mm diameter. Rapier uses the same scaled track, pocket tray, and separators, with the ball collider unchanged.

Regenerate with Python 3.13 and bpy 5.3.0:

```sh
python scripts/roulette-model/build.py --variant jewelry --renders none
```

The command writes [roulette-wheel-jewelry.glb](../../public/roulette/roulette-wheel-jewelry.glb), [roulette-jewelry.blend](roulette-jewelry.blend), and the [gem-atlas.png](textures/gem-atlas.png) source. The GLB is about 4.1 MiB and contains the alpha blended gem texture. The shared dealer board uses six separately hit-tested canvas cells aligned above the corresponding number columns.
