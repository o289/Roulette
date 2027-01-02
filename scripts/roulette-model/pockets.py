"""Read the pocket arrays from the shared TypeScript rules (no bpy needed)."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
DATA = (ROOT / "shared/games/common/roulette.ts").read_text()


def _numbers(pattern):
    # 配列は複数行で末尾にカンマがあるので、区切らずに数字だけを拾う。
    return [int(n) for n in re.findall(r"\d+", re.search(pattern, DATA)[1])]


def pocket_order(variant):
    return _numbers(rf"{variant.upper()}_ORDER = \[([\d,\s]+)\]")


def red_numbers():
    return set(_numbers(r"EUROPEAN_RED_NUMBERS = new Set\(\[([\d,\s]+)\]"))
