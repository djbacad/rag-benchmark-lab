"""Load the Windows system runtime before PyMuPDF loads Anaconda's older copy."""

import sys
from pathlib import Path

if sys.platform == "win32" and (Path(sys.base_prefix) / "msvcp140.dll").is_file():
    import ctypes

    # Anaconda's bundled MSVCP140 14.29 crashes native Chroma writes. Use only System32.
    _msvc = ctypes.WinDLL("msvcp140.dll", winmode=0x00000800)  # LOAD_LIBRARY_SEARCH_SYSTEM32
