import uuid
import datetime as dt

from sqlalchemy import (
    Column, String, Text, Integer, Float, Boolean, DateTime, ForeignKey, JSON
)
from sqlalchemy.orm import relationship

from database import Base


def gen_id():
    return str(uuid.uuid4())


def now():
    return dt.datetime.utcnow()


class Project(Base):
    __tablename__ = "projects"
    id = Column(String, primary_key=True, default=gen_id)
    name = Column(String, nullable=False)
    key = Column(String, unique=True, nullable=False)  # e.g. "BUG" -> BUG-1042
    description = Column(Text, default="")
    created_at = Column(DateTime, default=now)

    components = relationship("Component", back_populates="project")
    issues = relationship("Issue", back_populates="project")


class Component(Base):
    __tablename__ = "components"
    id = Column(String, primary_key=True, default=gen_id)
    project_id = Column(String, ForeignKey("projects.id"))
    name = Column(String, nullable=False)

    project = relationship("Project", back_populates="components")


class User(Base):
    __tablename__ = "users"
    id = Column(String, primary_key=True, default=gen_id)
    name = Column(String, nullable=False)
    email = Column(String, unique=True, nullable=False)
    role = Column(String, default="developer")  # admin | developer | reporter
    created_at = Column(DateTime, default=now)


class Issue(Base):
    __tablename__ = "issues"
    id = Column(String, primary_key=True, default=gen_id)
    project_id = Column(String, ForeignKey("projects.id"))
    display_key = Column(String, unique=True)  # e.g. BUG-1042
    title = Column(String, nullable=False)
    description = Column(Text, default="")

    status = Column(String, default="open")       # open, in_progress, resolved, closed, reopened
    severity = Column(String, default="MEDIUM")    # LOW, MEDIUM, HIGH, CRITICAL
    priority = Column(String, default="P3")        # P0-P3
    component = Column(String, default="")
    labels = Column(JSON, default=list)

    reporter_id = Column(String, ForeignKey("users.id"), nullable=True)
    assignee_id = Column(String, ForeignKey("users.id"), nullable=True)

    source = Column(String, default="manual")  # manual | error_ingestion | browser_reporter | ci

    # AI triage metadata
    ai_confidence = Column(Float, nullable=True)
    ai_reasoning = Column(Text, nullable=True)
    ai_root_cause = Column(Text, nullable=True)

    duplicate_of = Column(String, ForeignKey("issues.id"), nullable=True)

    created_at = Column(DateTime, default=now)
    updated_at = Column(DateTime, default=now, onupdate=now)

    project = relationship("Project", back_populates="issues")
    comments = relationship("Comment", back_populates="issue")
    error_groups = relationship("ErrorGroup", back_populates="issue")


class Comment(Base):
    __tablename__ = "comments"
    id = Column(String, primary_key=True, default=gen_id)
    issue_id = Column(String, ForeignKey("issues.id"))
    author_id = Column(String, ForeignKey("users.id"), nullable=True)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime, default=now)

    issue = relationship("Issue", back_populates="comments")


class ActivityLog(Base):
    __tablename__ = "activity_log"
    id = Column(String, primary_key=True, default=gen_id)
    issue_id = Column(String, ForeignKey("issues.id"))
    actor = Column(String, default="system")
    action = Column(String)          # created, status_changed, ai_triage, assigned, etc.
    detail = Column(JSON, default=dict)
    created_at = Column(DateTime, default=now)


# ---- Error ingestion (SDK-driven) ----

class ErrorGroup(Base):
    """
    A deduplicated 'bucket' of identical/near-identical errors.
    Created from a deterministic fingerprint; optionally linked to an Issue.
    """
    __tablename__ = "error_groups"
    id = Column(String, primary_key=True, default=gen_id)
    project_id = Column(String, ForeignKey("projects.id"))
    fingerprint = Column(String, index=True, nullable=False)

    title = Column(String)             # e.g. exception type + top frame
    exception_type = Column(String)
    sample_message = Column(Text)
    sample_stack_trace = Column(Text)

    occurrences = Column(Integer, default=0)
    affected_users = Column(Integer, default=0)
    first_seen = Column(DateTime, default=now)
    last_seen = Column(DateTime, default=now)

    issue_id = Column(String, ForeignKey("issues.id"), nullable=True)

    issue = relationship("Issue", back_populates="error_groups")
    events = relationship("ErrorEvent", back_populates="group")


class ErrorEvent(Base):
    """A single raw error event received from the SDK."""
    __tablename__ = "error_events"
    id = Column(String, primary_key=True, default=gen_id)
    group_id = Column(String, ForeignKey("error_groups.id"))
    project_id = Column(String, ForeignKey("projects.id"))

    exception_type = Column(String)
    message = Column(Text)
    stack_trace = Column(Text)
    endpoint = Column(String, nullable=True)
    environment = Column(String, default="production")
    app_version = Column(String, nullable=True)
    user_hash = Column(String, nullable=True)  # hashed/anonymized user identifier
    metadata_json = Column(JSON, default=dict)

    received_at = Column(DateTime, default=now)

    group = relationship("ErrorGroup", back_populates="events")


class ApiKey(Base):
    __tablename__ = "api_keys"
    id = Column(String, primary_key=True, default=gen_id)
    project_id = Column(String, ForeignKey("projects.id"))
    key = Column(String, unique=True, nullable=False)
    label = Column(String, default="default")
    created_at = Column(DateTime, default=now)
    revoked = Column(Boolean, default=False)
