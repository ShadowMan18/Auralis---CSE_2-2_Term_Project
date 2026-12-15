from contextlib import contextmanager
import logging
import os
import time
from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, sessionmaker

load_dotenv()

logger = logging.getLogger(__name__)

DATABASE_URL = os.environ.get('DATABASE_URL')


def _build_engine(url: str):
    kwargs = {'pool_pre_ping': True}
    if url.startswith('postgresql'):
        kwargs['connect_args'] = {'connect_timeout': 15}
    eng = create_engine(url, **kwargs)
    if url.startswith('sqlite'):
        @event.listens_for(eng, 'connect')
        def _set_sqlite_pragma(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute('PRAGMA foreign_keys=ON')
            cursor.close()
    return eng


engine = _build_engine(DATABASE_URL) if DATABASE_URL else None

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


def configure_database(url: str):
    """Reconfigure the global engine/sessionmaker (used primarily by tests)."""
    global DATABASE_URL, engine
    DATABASE_URL = url
    if engine is not None:
        engine.dispose()
    engine = _build_engine(url)
    SessionLocal.configure(bind=engine)
    return engine


def run_with_db_retry(fn, max_attempts: int = 3, backoff_s: float = 0.75):
    """Execute a DB operation with retry to ride out Neon idle-suspend wakeups."""
    last_exc = None
    for attempt in range(1, max_attempts + 1):
        try:
            return fn()
        except OperationalError as exc:
            last_exc = exc
            if attempt == max_attempts:
                break
            logger.warning(
                "Transient DB error (attempt %d/%d, retrying in %.2fs): %s",
                attempt, max_attempts, backoff_s * attempt, exc,
            )
            if engine is not None:
                engine.dispose()
            time.sleep(backoff_s * attempt)
    raise last_exc


@contextmanager
def get_db_connection():
    if engine is None:
        raise RuntimeError("DATABASE_URL is not configured.")
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@contextmanager
def get_raw_db_connection():
    """Yield a raw DBAPI connection (with Neon wakeup retry) for streaming/COPY."""
    if engine is None:
        raise RuntimeError("DATABASE_URL is not configured.")
    conn = run_with_db_retry(engine.raw_connection)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()