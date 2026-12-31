"""Tests for state_performance.seconds_per_char — three-branch contract."""
import os
import uuid
import pytest


@pytest.fixture
def isolated_studio_db(tmp_path):
    """Provide a fresh isolated studio DB for each test."""
    studio_db_path = tmp_path / f"studio_{uuid.uuid4().hex}.db"
    os.environ["STUDIO_DB_PATH"] = str(studio_db_path)

    import app.db.core
    import importlib
    importlib.reload(app.db.core)
    app.db.core.init_db()

    yield studio_db_path

    if studio_db_path.exists():
        try:
            os.unlink(studio_db_path)
        except OSError:
            pass


class TestSecondsPerChar:
    """Pin the seconds_per_char: a measured speed or nothing."""

    def test_warm_path_returns_inverse_of_recorded_cps(self, isolated_studio_db):
        """engine_cps has a positive entry → return 1/cps."""
        from app.db.state_performance import seconds_per_char, update_performance_metrics

        update_performance_metrics(engine_cps={"xtts": 16.7})

        result = seconds_per_char("xtts")

        assert result is not None
        assert abs(result - 1.0 / 16.7) < 1e-9

    def test_unmeasured_engine_returns_none(self, isolated_studio_db):
        """No recorded speed → None, never a default rate."""
        from app.db.state_performance import seconds_per_char

        result = seconds_per_char("xtts")

        assert result is None

    def test_zero_recorded_cps_returns_none(self, isolated_studio_db):
        from app.db.state_performance import seconds_per_char, update_performance_metrics

        update_performance_metrics(engine_cps={"xtts": 0.0})

        assert seconds_per_char("xtts") is None
