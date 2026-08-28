"""
Database setup.

Uses SQLite by default so the whole project runs with zero external
services (great for a hackathon demo / first run). For production,
set DATABASE_URL to a real Postgres connection string, e.g.:

    DATABASE_URL=postgresql+psycopg2://user:pass@localhost:5432/bugintel

See /database/schema.sql for the full Postgres schema (with pgvector,
partitioning notes, indexes, etc.) intended for production use.
"""
import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./bugintel.db")

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
