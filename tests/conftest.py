import pytest
from helpers import Window

from engine import windows


@pytest.fixture
def window(monkeypatch):
    fixture = Window()
    monkeypatch.setattr(windows, "adapter", lambda *a, **k: fixture)
    monkeypatch.setattr(windows.time, "sleep", lambda *a: None)
    return fixture
