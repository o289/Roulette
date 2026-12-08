#!/usr/bin/env bash
set -euo pipefail
PYTHON_BIN="${CASINO_BPY_PYTHON:-python3.13}"
"$PYTHON_BIN" -c 'import bpy; assert bpy.app.version_string == "5.3.0", bpy.app.version_string'
"$PYTHON_BIN" "$(dirname "$0")/build.py"
