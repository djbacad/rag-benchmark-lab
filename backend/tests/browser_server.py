"""Read the downloaded PDFs, but never access paid services or write real comparisons."""

import os
import tempfile
from pathlib import Path

import uvicorn

os.environ["OPENAI_API_KEY"] = ""
os.environ["API_KEY_OPENAI"] = ""

from app import store
from app.main import app

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as test_dir:
        store.LAB = Path(test_dir)
        uvicorn.run(app, host="127.0.0.1", port=8051)
