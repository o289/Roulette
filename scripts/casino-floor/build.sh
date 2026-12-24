#!/usr/bin/env sh
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PYTHON_BIN=${CASINO_BPY_PYTHON:-python3.13}
if command -v "$PYTHON_BIN" >/dev/null 2>&1 && "$PYTHON_BIN" -c 'import bpy' >/dev/null 2>&1; then
  exec "$PYTHON_BIN" "$SCRIPT_DIR/build.py" "$@"
fi
BLENDER_BIN=${CASINO_BLENDER_BIN:-blender}
if command -v "$BLENDER_BIN" >/dev/null 2>&1; then
  exec "$BLENDER_BIN" -b --python "$SCRIPT_DIR/build.py"
fi
printf '%s\n' 'Blender is required. Install bpy==5.3.0 for Python 3.13 or provide blender on PATH.' >&2
exit 1
