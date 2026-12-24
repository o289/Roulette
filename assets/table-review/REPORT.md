# ルーレットテーブル 統合確認レポート

## 成果物

統合デモは `/`、ホイール単体とテーブル単体は、統合卓の開発パネルにある「ホイール」「テーブル」で開けます。テーブルのBlenderソースと編集用シーン、GLB、テクスチャ、Blenderレンダーをこのフォルダーに収録しています。

| Blenderレンダー | 画像                                               |
| --------------- | -------------------------------------------------- |
| テーブル斜め    | ![テーブル斜めレンダー](renders/table-oblique.png) |
| テーブル上面    | ![テーブル上面レンダー](renders/table-top.png)     |
| チップトレイ    | ![トレイ詳細レンダー](renders/tray-detail.png)     |

統合シーンの最終レビュー画像（Blender出力）:

| 卓全体・上面                                 | 斜め視点                                    | ベット盤とチップ詳細                            |
| -------------------------------------------- | ------------------------------------------- | ----------------------------------------------- |
| ![統合上面](preview/integrated-overhead.png) | ![統合斜め](preview/integrated-oblique.png) | ![盤面とチップ](preview/board-chips-detail.png) |

上面・斜め画像ではホイールが左、盤面と載せたチップが右に見え、トリムが連続していることを確認しました。これらはBlenderの統合シーンから書き出したレビュー画像です。ブラウザーのドラッグ操作、全画面表示、FPS値の実測確認を示すものではありません。

参考画像: [テーブルレイアウト](../テーブルレイアウト完成図.png) · [素材イメージ](../テーブル素材イメージ.png)

## 寸法と配置

テーブルはX/Z面に広がり、Y軸を高さに使います。フェルト面をY=0とし、テーブル寸法は幅2.82 m、奥行き1.48 mです。ルーレットはX=−0.85 m、半径0.415 m、ベット盤はX=0.40 m、幅1.55 m・奥行き0.678 mに配置しています。ディーラー側とプレイヤー側のトレイはX=0.40 m、Z=−0.465 m／+0.465 mです。チップが載るトレイ内側の高さはY=0.016 mです。

GLBの実形状を調べると、外形はX=±1.41 m、Z=±0.74 m、Y=−0.80〜+0.0465 mでした。ルーレットと内側の真鍮レールの最小間隔は34 mmです。チップ寸法は直径39 mm、厚さ3.3 mmです。レイアウト値は [`src/game/scene/table-layout.json`](../../src/game/scene/table-layout.json) にまとめ、Blender生成コードとアプリ側で共有しています。

最終テーブルGLBは36メッシュ、三角形16,348個、1,631,928バイトです。SHA-256: `b4d34d3f4800c9ee7101a7e2ff5afbc97a1ddd7875429afa83e236a1625c582d`。実行時モデルは [casino-table.glb](../../public/table/casino-table.glb)、Blender編集シーンは [table.blend](table.blend)、生成コードは [build.py](../../scripts/table-model/build.py) です。真鍮の上端を革の上面より1.5 mm高くし、同じ平面に重なる描画を解消しました。

主な部品はウォールナットの天板と脚・幕板、深緑フェルト、丸みをつけた革張り風アームレスト、細い真鍮飾り、区画付きチップトレイです。Blenderの生成コードで形状と素材を作り、GLBにして実行時に読み込みます。実行時のテーブルGLBは [`../../public/table/casino-table.glb`](../../public/table/casino-table.glb) で、配信URLは `/table/casino-table.glb` です。

統合画面はThree.jsの単一シーンにテーブル、ホイール、ボール、チップの4つのGLBを読み込みます。実行時ファイルは `public/table/casino-table.glb`、`public/roulette/roulette-wheel.glb`、`public/roulette/roulette-ball.glb`、`public/chips/casino-chip.glb` です。環境画像には `public/roulette/salon.hdr` を使います。ベット盤は共有レイアウトデータから描くキャンバステクスチャとして重ねます。画面の操作やカメラ切り替えはReactから同じシーンを制御します。関連する実装は [table layout](../../src/game/scene/table-layout.json)、[table model](../../src/game/scene/table-model.ts)、[integrated scene](../../src/game/scene/integrated-scene.ts)、[wheel component](../../src/game/wheel/wheel-component.ts)、[board mapping](../../src/game/board/board-world.ts) にあります。

## 操作

画面内のカメラ切り替えは「卓全体」「ホイール」「ベット盤」「結果」の4種類です。プレイヤー側トレイのチップをベット盤へドラッグすると賭けられます。「1枚取消」で直前のチップを戻せます。受付停止、回転、リセット、全画面表示も用意しています。

開発環境の `/` を開くと診断パネルが表示されます。描画サイズ、描画呼び出し数、三角形数、FPS、ベット数、ホイール状態を確認でき、盤面診断表示の切り替えと画像保存もできます。このFPS欄は実装済みですが、今回ブラウザー上で値を計測・記録したわけではありません。

## 自動診断の結果

`node --experimental-strip-types scripts/table-diagnostics.mjs` は成功しました。レイアウトとトレイの範囲、チップ置き場、GLBのY-up形状と接触高さを確認します。さらに、17のストレート、5/8のスプリット、4/5/7/8のコーナー、0の配置をThree.jsのカメラ投影とレイキャストに通し、盤面の元のベットIDへ戻ることを確かめます。各30/60/144 Hz設定では2つのシードで物理演算の結果を確認します。

プロジェクト全体の `npm run typecheck`、`npm run build`、ボード診断、チップ診断、物理診断も成功しました。物理診断は30/60/144 Hzで各50回、60 Hzで連続50回を実行し、同時初期化も確認しています。別途、同じ8シードを30/60/144 Hz設定で動かした比較では、ポケットとシミュレーション上の終了時刻がすべて一致し、時刻差は0秒、平均終了時刻は28.1396秒でした。これは固定刻み物理演算のシミュレーション時間で、ブラウザー上の演出時間ではありません。

テーブル、ホイール、ボール、チップの4つのGLBと、スタジオHDR画像について、HTTP 200と配信内容・作業フォルダー内ファイルのバイト一致を確認しました。ベット盤はGLBではなく、盤面定義から生成するテクスチャです。`wheel-physics.ts`、`wheel-geometry.json`、`board-model.ts`、`board-bets.ts`、`chip-model.ts` と、ホイール・ボール・チップGLBは以前の配布物からバイト単位で変わっていません。

カメラ設定を使った幾何計算では、1280×720、1920×1080、2560×1440の各比率でテーブル全体とベット盤・プレイヤートレイが画角内に収まりました。これはカメラ視錐台の計算で、画面上での表示やHUDとの重なりを確認した結果ではありません。

今回の確認ではブラウザーや画面操作を使っていません。そのため、ドラッグ操作の実画面確認、フルスクリーンなど表示モードの実画面確認、ブラウザーFPSの計測結果は報告していません。ここに掲載した3枚はBlenderから出力した画像です。

## 参考にした製品寸法と素材

提供された参考画像の深緑色フェルト、濃色ウォールナット、革張り風アームレストをもとにしています。以下はスケールや仕上げを比較するためのメーカー資料です。

- [TCS John Huxley Roulette Gaming Table](https://tcsjohnhuxley.com/us/product/roulette-gaming-table/) — 標準寸法285 × 160 cm。合成クロス、革・ビニール製アームレストの選択肢。
- [TCS John Huxley Scaled-Down Tables](https://tcsjohnhuxley.com/wp-content/uploads/2024/02/Scaled-Down-Tables-CIS-2024-1.pdf#page=2) — スタジオ用テーブル寸法2424 × 1456 mm。
- [TCS John Huxley Saturn Roulette Wheel](https://tcsjohnhuxley.com/wp-content/uploads/2023/03/Saturn-Roulette-Wheel-CIS-2024-11.24.pdf#page=2) — 直径830 mm。
- [TCS John Huxley Float Covers and Display Racks](https://tcsjohnhuxley.com/us/product/float-covers-display-racks/) — チップラック金具の参考。
