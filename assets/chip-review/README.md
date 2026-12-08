# Casino chip model review

`chips.blend` contains the neutral 39 mm × 3.3 mm chip model and packed 128 × 128 normal and roughness maps. The browser asset is `public/chips/casino-chip.glb`.

Generate the GLB and Blender source without launching the Blender application, using the prepared Python 3.13.9 environment with bpy 5.3.0:

```sh
/tmp/roulette-bpy313/bin/python scripts/chip-model/build.py --renders none
```

To set up a compatible environment in the project:

```sh
python3.13 -m venv .venv-chip
.venv-chip/bin/python -m pip install -r scripts/chip-model/requirements.txt
.venv-chip/bin/python scripts/chip-model/build.py --renders none
```

Pass `--renders all` instead of `--renders none` to also regenerate the six single-chip and six stack preview images in `assets/chip-review/renders/`.
