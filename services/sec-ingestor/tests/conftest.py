from pathlib import Path
import sys

_SRC = Path(__file__).resolve().parents[1] / "src"
_SRC_STR = str(_SRC)
if _SRC_STR not in sys.path:
    sys.path.insert(0, _SRC_STR)
