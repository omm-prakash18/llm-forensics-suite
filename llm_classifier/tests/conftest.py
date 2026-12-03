import os
import sys

import pytest

SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src")
sys.path.insert(0, SRC)


@pytest.fixture
def client(tmp_path, monkeypatch):
    """A TestClient backed by a throwaway dataset file and no LLM key."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    import app as app_module
    monkeypatch.setattr(app_module, "DATA_FILE", str(tmp_path / "datasets.json"))
    from fastapi.testclient import TestClient
    return TestClient(app_module.app)
