import importlib
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

TESTS_DIR = Path(__file__).resolve().parent
BACKEND_DIR = TESTS_DIR.parent
sys.path.insert(0, str(TESTS_DIR))

from db_safety import (  # noqa: E402
    SAFE_POSTGRES_DB_NAME,
    UnsafeTestDatabaseError,
    assert_safe_test_database,
    database_name_from_url,
    is_safe_test_database_url,
)

DAILY_POSTGRES_URL = "postgresql+psycopg://mentor:mentor_dev_password@127.0.0.1:5432/project_mentor"
TEST_POSTGRES_URL = "postgresql+psycopg://mentor:mentor_dev_password@127.0.0.1:5432/project_mentor_test"


@pytest.mark.parametrize(
    "url",
    [
        TEST_POSTGRES_URL,
        "postgresql://mentor:mentor_dev_password@localhost:55432/project_mentor_test",
        "postgresql+psycopg://mentor:pw@db:5432/feature_x_test",
    ],
)
def test_safe_postgres_test_database_is_allowed(url):
    assert is_safe_test_database_url(url) is True
    assert_safe_test_database(url)


@pytest.mark.parametrize(
    "url",
    [
        DAILY_POSTGRES_URL,
        "postgresql://mentor:mentor_dev_password@localhost:5432/project_mentor",
        "postgresql+psycopg://mentor:pw@db:5432/postgres",
        "postgresql+psycopg://mentor:pw@db:5432/project_mentor_dev",
        "postgresql+psycopg://mentor:pw@db:5432/project_mentor_testing",
        "postgresql+psycopg://mentor:pw@db:5432/project_mentor_test_backup",
    ],
)
def test_daily_or_non_test_postgres_database_is_rejected(url):
    with pytest.raises(UnsafeTestDatabaseError) as exc_info:
        assert_safe_test_database(url)
    message = str(exc_info.value)
    assert "拒绝在非测试数据库" in message
    assert "未执行任何清理操作" in message


@pytest.mark.parametrize(
    "url",
    [
        "sqlite+aiosqlite:///:memory:",
        "sqlite+aiosqlite:///C:/Temp/project_mentor_pytest.db",
        "sqlite:///./tests/test.db",
    ],
)
def test_safe_sqlite_test_database_is_allowed(url):
    assert is_safe_test_database_url(url) is True
    assert_safe_test_database(url)


@pytest.mark.parametrize(
    "url",
    [
        "sqlite+aiosqlite:///./project_mentor.db",
        "sqlite:///C:/data/project_mentor.db",
        "mysql://user:pw@localhost/project_mentor_test",
        "",
    ],
)
def test_non_test_or_unsupported_database_is_rejected(url):
    with pytest.raises(UnsafeTestDatabaseError):
        assert_safe_test_database(url)


def test_sqlite_check_only_inspects_file_name_not_directory(tmp_path):
    # tmp_path 通常包含 pytest 字样，不能因为目录名含 test 就放行日常库文件名。
    daily_file = tmp_path / "project_mentor.db"
    assert is_safe_test_database_url(f"sqlite+aiosqlite:///{daily_file.as_posix()}") is False


def test_safe_postgres_database_name_constant_and_parsing():
    assert SAFE_POSTGRES_DB_NAME == "project_mentor_test"
    assert database_name_from_url(TEST_POSTGRES_URL) == "project_mentor_test"
    assert database_name_from_url(DAILY_POSTGRES_URL) == "project_mentor"


def test_wipe_database_refuses_unsafe_targets_without_deleting_rows(tmp_path, monkeypatch):
    core = importlib.import_module("test_core_flow")

    daily_file = tmp_path / "project_mentor.db"
    conn = sqlite3.connect(daily_file)
    conn.execute("CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute("INSERT INTO projects (name) VALUES ('daily-data-sentinel')")
    conn.commit()
    conn.close()

    monkeypatch.setattr(core.settings, "database_url", f"sqlite+aiosqlite:///{daily_file.as_posix()}")
    with pytest.raises(UnsafeTestDatabaseError):
        core._wipe_database()

    conn = sqlite3.connect(daily_file)
    rows = conn.execute("SELECT name FROM projects").fetchall()
    conn.close()
    assert rows == [("daily-data-sentinel",)]

    # 日常 PostgreSQL 库同样在建立连接前被拒绝。
    monkeypatch.setattr(core.settings, "database_url", DAILY_POSTGRES_URL)
    with pytest.raises(UnsafeTestDatabaseError):
        core._wipe_database()


def test_environment_switch_cannot_bypass_safety(monkeypatch):
    monkeypatch.setenv("ALLOW_UNSAFE_TEST_DB", "1")
    monkeypatch.setenv("SKIP_DB_SAFETY", "1")
    with pytest.raises(UnsafeTestDatabaseError):
        assert_safe_test_database(DAILY_POSTGRES_URL)


def test_wipe_database_still_works_on_safe_sqlite_database(tmp_path, monkeypatch):
    core = importlib.import_module("test_core_flow")

    test_file = tmp_path / "project_mentor_pytest.db"
    conn = sqlite3.connect(test_file)
    conn.execute("CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute("INSERT INTO projects (name) VALUES ('to-be-wiped')")
    conn.commit()
    conn.close()

    monkeypatch.setattr(core.settings, "database_url", f"sqlite+aiosqlite:///{test_file.as_posix()}")
    core._wipe_database()

    conn = sqlite3.connect(test_file)
    rows = conn.execute("SELECT name FROM projects").fetchall()
    conn.close()
    assert rows == []


def _collect_core_flow(extra_env: dict[str, str]):
    env = os.environ.copy()
    env.update(extra_env)
    env.setdefault("DEEPSEEK_API_KEY", "test-key")
    return subprocess.run(
        [
            sys.executable, "-m", "pytest", "tests/test_core_flow.py",
            "--collect-only", "-q", "-p", "no:cacheprovider",
        ],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )


def test_pytest_collection_accepts_project_mentor_test_database():
    result = _collect_core_flow({"DATABASE_URL": TEST_POSTGRES_URL})
    assert result.returncode == 0, result.stdout + result.stderr
    assert "13 tests collected" in result.stdout


def test_pytest_collection_refuses_daily_project_mentor_database():
    result = _collect_core_flow({
        "DATABASE_URL": DAILY_POSTGRES_URL,
        "ALLOW_UNSAFE_TEST_DB": "1",
        "SKIP_DB_SAFETY": "1",
    })
    output = result.stdout + result.stderr
    assert result.returncode != 0
    assert "UnsafeTestDatabaseError" in output
    assert "拒绝在非测试数据库" in output
