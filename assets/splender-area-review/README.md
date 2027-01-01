# SPLENDERの部屋(3案)の資料

Issue #234 の計画で参照する、SPLENDERの部屋「シルクロードの商店街」の3案「昼の市場通り」「夕暮れの隊商宿」「夜のランタン市」の完成イメージと図です。

| ファイル                                    | 内容                                               |
| ------------------------------------------- | -------------------------------------------------- |
| `01-day.png`、`02-dusk.png`、`03-night.png` | 昼の市場通り、夕暮れの隊商宿、夜のランタン市の見本 |
| `04-before-after.png` 〜 `08-steps.png`     | 計画の説明の図                                     |
| `day.py`、`sunset.py`、`night.py`           | 昼の市場通り、夕暮れの隊商宿、夜のランタン市の生成 |
| `kit.py`                                    | 3つの生成スクリプトが使う共通の部品と、撮影の処理  |

`kit.py` は、`assets/roulette-area-review/` の `light.py`、`common.py` を使います(`common.py` は `scripts/grand-seven-model/room.py` も使います)。卓などは `public/` の GLB を読み込みます。

画像は Blender(bpy)で描画したものです。卓の上のカード、貴族、宝石、ベット盤は仮の形で、ゲームでは実行時に描きます。

## 作り直し

リポジトリの一番上で実行します。

```sh
python3.13 -m pip install bpy==5.3.0
python3.13 -B assets/splender-area-review/day.py
python3.13 -B assets/splender-area-review/sunset.py
python3.13 -B assets/splender-area-review/night.py
```

このフォルダに、`G_day*`(昼)、`H_sunset*`(夕暮れ)、`I_night*`(夜)の PNG と GLB ができます(コミットしないでください)。

実装した後は、`scripts` 側の生成スクリプトを正とします。ここのスクリプトは計画の時点の資料です。
