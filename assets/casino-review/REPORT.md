# VIP casino background

## 造形とゲームへの統合

既存の2.82 × 1.48mルーレット卓の寸法とY-up座標を基準に、手前のVIPエリア、中景のアーチ、遠景のカジノフロアをBlender Python APIで作りました。暗いウォールナットと真鍮の壁面、赤いカーテン、サイドソファとランプ、ワインレッドのカーペット、シャンデリア、遠景テーブルと左右のスロット列を含みます。背景にだけ使う3ゾーンの静的メッシュとしてまとめ、既存の卓、盤、チップ、ホイール、物理演算には手を加えていません。

近景は家具や柱の面取りを含む形状、中景はアーチ・布・観葉植物の輪郭、遠景は統合済みの簡略形状で構成しています。木目とカーペットの繰返し模様はPythonで生成した256×256 PNGです。発光球と一つの背景PointLightで暖色灯を表現し、背景メッシュの動的影は無効にしています。

統合アプリはGLBを独立して非同期ロードします。統合卓の開発パネルにある「カジノ背景」では背景全体/VIP/遠景/照明/Fog/Wireframeを切り替え、背景・卓の明るさを調整できます。通常、BET、ホイール、当選ポケット、背景確認のカメラ切替と描画メトリクスも表示します。通常・背景視点は広角、ゲーム操作用のBET・ホイール・当選視点は従来に近い画角です。結果UIは従来どおり不透明な黒い独立レイヤーで暗転し、背景3Dとゲーム状態は保持します。

## ファイル

- `scripts/casino-background/build.py` — 個別部品、プレビュー、GLBを再生成するスクリプト。
- `scripts/casino-background/requirements.txt` — Blender Python API 5.3.0を指定。
- `scripts/casino-background/build.sh` — 準備済みPython環境での再生成入口。
- `assets/casino-review/vip-casino.blend` — 個別部品を保持したBlenderソースとレビュー用カメラ/照明。
- `assets/casino-review/vip-casino-preview.png` — Blenderでの全体確認レンダー。実ゲーム画角の確認には統合ブラウザ画面を使います。
- `assets/casino-review/textures/` — 生成元テクスチャPNG。
- `public/casino/vip-casino.glb` — ゲームで読み込む背景モデル。VIP、中景、遠景の3メッシュで、テクスチャはGLBに埋め込み。

画像生成、ダウンロード素材、追加ランタイム依存は使用していません。GLBは1,626,272 bytes、内部テクスチャ2枚は計201,406 bytes、3 mesh・16 material・25 primitives・32,664 trianglesです。生成時のBlender Python APIは5.3.0、Pythonは3.13です。

## 再生成

```sh
python3.13 -m pip install -r scripts/casino-background/requirements.txt
python3.13 scripts/casino-background/build.py
```

ブラウザ用ビルドと型確認は `npm run build` および `npm run typecheck` で実施します。`vp build` には既存Three.js依存を含む約5.25MBのJavaScriptバンドル警告があります。
