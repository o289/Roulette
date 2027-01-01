# ルーレットの部屋(D案)の資料

Issue #233 の計画で参照する、D案「火山の黒曜石の舞台」の完成イメージと図です。

| ファイル                        | 内容                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `01-goal.png` 〜 `05-steps.png` | 完成イメージと、計画の説明の図                                                           |
| `volcano.py`                    | D案の生成スクリプト                                                                      |
| `light.py`、`common.py`         | `volcano.py` が使う共通の部品(`common.py` は `scripts/grand-seven-model/room.py` も使う) |

画像は Blender(bpy)で描画したものです。盤の数字は見本として仮に印字したもので、ゲームでは実行時に描きます。

## 作り直し

リポジトリの一番上で実行します。

```sh
python3.13 -m pip install bpy==5.3.0
python3.13 -B assets/roulette-area-review/volcano.py
```

このフォルダに `D_volcano.png` と `D_volcano.glb` ができます(コミットしないでください)。

実装した後は、`scripts` 側の生成スクリプトを正とします。ここのスクリプトは計画の時点の資料です。
