#Test_2
import itertools
import secrets
from typing import List

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import func

import models
import schemas
from database import Base, engine, get_db
from fingerprint import compute_fingerprint
from ai_engine import run_ai_triage, find_duplicate_candidates

Base.metadata.create_all(bind=engine)

app = FastAPI(title="BugIntel API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_issue_counter = itertools.count(1)


def _next_display_key(db: Session, project: models.Project, exclude_issue_id: str | None = None) -> str:
    """Count existing issues in the project, excluding the row being numbered
    (it may already be committed with a NULL display_key by the time this runs)."""
    q = db.query(func.count(models.Issue.id)).filter(models.Issue.project_id == project.id)
    if exclude_issue_id:
        q = q.filter(models.Issue.id != exclude_issue_id)
    count = q.scalar() or 0
    return f"{project.key}-{count + 1}"


def _get_or_create_user(db: Session, email: str | None) -> models.User | None:
    if not email:
        return None
    user = db.query(models.User).filter(models.User.email == email).first()
    if not user:
        user = models.User(name=email.split("@")[0], email=email, role="reporter")
        db.add(user)
        db.commit()
        db.refresh(user)
    return user


def _log(db: Session, issue_id: str, actor: str, action: str, detail: dict | None = None):
    db.add(models.ActivityLog(issue_id=issue_id, actor=actor, action=action, detail=detail or {}))
    db.commit()


# ---------------- Projects ----------------

@app.post("/projects", response_model=schemas.ProjectOut)
def create_project(body: schemas.ProjectCreate, db: Session = Depends(get_db)):
    if db.query(models.Project).filter(models.Project.key == body.key).first():
        raise HTTPException(400, "Project key already exists")
    project = models.Project(name=body.name, key=body.key.upper(), description=body.description)
    db.add(project)
    db.commit()
    db.refresh(project)

    api_key = models.ApiKey(project_id=project.id, key=f"bik_{secrets.token_hex(16)}", label="default")
    db.add(api_key)
    db.commit()
    return project


@app.get("/projects", response_model=List[schemas.ProjectOut])
def list_projects(db: Session = Depends(get_db)):
    return db.query(models.Project).all()


@app.get("/projects/{project_id}/api-keys")
def list_api_keys(project_id: str, db: Session = Depends(get_db)):
    keys = db.query(models.ApiKey).filter(models.ApiKey.project_id == project_id, models.ApiKey.revoked == False).all()
    return [{"id": k.id, "key": k.key, "label": k.label} for k in keys]


# ---------------- Issues ----------------

@app.post("/issues", response_model=schemas.IssueOut)
def create_issue(body: schemas.IssueCreate, db: Session = Depends(get_db)):
    project = db.query(models.Project).get(body.project_id)
    if not project:
        raise HTTPException(404, "Project not found")

    reporter = _get_or_create_user(db, body.reporter_email)

    issue = models.Issue(
        project_id=project.id,
        title=body.title,
        description=body.description,
        reporter_id=reporter.id if reporter else None,
        source="manual",
    )

    if body.use_ai_suggestions:
        triage = run_ai_triage(body.title, body.description)
        issue.severity = triage.get("severity", "MEDIUM")
        issue.priority = triage.get("priority", "P2")
        issue.component = triage.get("component", "")
        issue.labels = triage.get("labels", [])
        issue.ai_confidence = triage.get("confidence")
        issue.ai_reasoning = triage.get("reasoning")
        issue.ai_root_cause = triage.get("potential_root_cause")

    db.add(issue)
    db.commit()
    issue.display_key = _next_display_key(db, project, exclude_issue_id=issue.id)
    db.commit()
    db.refresh(issue)

    _log(db, issue.id, "system", "created", {"source": "manual"})
    if body.use_ai_suggestions:
        _log(db, issue.id, "ai", "ai_triage", {"confidence": issue.ai_confidence})

    return issue


@app.get("/issues/{issue_id}/duplicates")
def get_duplicate_candidates(issue_id: str, db: Session = Depends(get_db)):
    issue = db.query(models.Issue).get(issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    candidates = find_duplicate_candidates(db, issue.project_id, issue.title, issue.description)
    candidates = [c for c in candidates if c["issue_id"] != issue.id]
    return candidates


@app.get("/issues", response_model=List[schemas.IssueOut])
def list_issues(project_id: str | None = None, status: str | None = None, db: Session = Depends(get_db)):
    q = db.query(models.Issue)
    if project_id:
        q = q.filter(models.Issue.project_id == project_id)
    if status:
        q = q.filter(models.Issue.status == status)
    return q.order_by(models.Issue.created_at.desc()).all()


@app.get("/issues/{issue_id}", response_model=schemas.IssueOut)
def get_issue(issue_id: str, db: Session = Depends(get_db)):
    issue = db.query(models.Issue).get(issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    return issue


@app.patch("/issues/{issue_id}", response_model=schemas.IssueOut)
def update_issue(issue_id: str, body: schemas.IssueUpdate, db: Session = Depends(get_db)):
    issue = db.query(models.Issue).get(issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    changes = {}
    for field, value in body.model_dump(exclude_unset=True).items():
        changes[field] = {"from": getattr(issue, field), "to": value}
        setattr(issue, field, value)
    db.commit()
    db.refresh(issue)
    _log(db, issue.id, "user", "updated", changes)
    return issue


@app.post("/issues/{issue_id}/comments")
def add_comment(issue_id: str, body: schemas.CommentCreate, db: Session = Depends(get_db)):
    issue = db.query(models.Issue).get(issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    author = _get_or_create_user(db, body.author_email)
    comment = models.Comment(issue_id=issue_id, author_id=author.id if author else None, body=body.body)
    db.add(comment)
    db.commit()
    _log(db, issue_id, "user", "commented", {})
    return {"status": "ok"}


@app.get("/issues/{issue_id}/activity")
def get_activity(issue_id: str, db: Session = Depends(get_db)):
    logs = db.query(models.ActivityLog).filter(models.ActivityLog.issue_id == issue_id).order_by(models.ActivityLog.created_at).all()
    return [{"actor": l.actor, "action": l.action, "detail": l.detail, "at": l.created_at} for l in logs]


# ---------------- Error ingestion (SDK entrypoint) ----------------

REDACT_KEYS = {"password", "token", "authorization", "secret", "api_key", "credit_card", "ssn"}


def _redact(metadata: dict) -> dict:
    return {k: ("[REDACTED]" if k.lower() in REDACT_KEYS else v) for k, v in metadata.items()}


@app.post("/ingest/error")
def ingest_error(body: schemas.ErrorEventIn, db: Session = Depends(get_db)):
    key_row = db.query(models.ApiKey).filter(models.ApiKey.key == body.api_key, models.ApiKey.revoked == False).first()
    if not key_row:
        raise HTTPException(401, "Invalid API key")

    project_id = key_row.project_id
    fp = compute_fingerprint(body.exception_type, body.stack_trace)

    group = db.query(models.ErrorGroup).filter(
        models.ErrorGroup.project_id == project_id, models.ErrorGroup.fingerprint == fp
    ).first()

    is_new_group = group is None
    if is_new_group:
        group = models.ErrorGroup(
            project_id=project_id,
            fingerprint=fp,
            title=f"{body.exception_type}: {body.message[:80]}",
            exception_type=body.exception_type,
            sample_message=body.message,
            sample_stack_trace=body.stack_trace,
            occurrences=0,
            affected_users=0,
        )
        db.add(group)
        db.commit()
        db.refresh(group)

    event = models.ErrorEvent(
        group_id=group.id,
        project_id=project_id,
        exception_type=body.exception_type,
        message=body.message,
        stack_trace=body.stack_trace,
        endpoint=body.endpoint,
        environment=body.environment,
        app_version=body.app_version,
        user_hash=body.user_hash,
        metadata_json=_redact(body.metadata),
    )
    db.add(event)

    group.occurrences += 1
    group.last_seen = models.now()
    if body.user_hash:
        distinct_users = db.query(func.count(func.distinct(models.ErrorEvent.user_hash))).filter(
            models.ErrorEvent.group_id == group.id
        ).scalar()
        group.affected_users = distinct_users or group.affected_users

    # Auto-create an Issue the first time this fingerprint is seen.
    if is_new_group:
        project = db.query(models.Project).get(project_id)
        issue = models.Issue(
            project_id=project_id,
            title=group.title,
            description=f"Auto-detected from production error events.\n\nSample message: {body.message}",
            source="error_ingestion",
        )
        triage = run_ai_triage(group.title, event.message, body.stack_trace)
        issue.severity = triage.get("severity", "MEDIUM")
        issue.priority = triage.get("priority", "P2")
        issue.component = triage.get("component", "")
        issue.labels = triage.get("labels", [])
        issue.ai_confidence = triage.get("confidence")
        issue.ai_reasoning = triage.get("reasoning")
        issue.ai_root_cause = triage.get("potential_root_cause")
        db.add(issue)
        db.commit()
        issue.display_key = _next_display_key(db, project, exclude_issue_id=issue.id)
        db.commit()
        db.refresh(issue)
        group.issue_id = issue.id
        _log(db, issue.id, "system", "created", {"source": "error_ingestion", "fingerprint": fp})

    db.commit()
    return {"group_id": group.id, "fingerprint": fp, "issue_id": group.issue_id, "is_new_group": is_new_group}


@app.get("/projects/{project_id}/error-groups")
def list_error_groups(project_id: str, db: Session = Depends(get_db)):
    groups = (
        db.query(models.ErrorGroup)
        .filter(models.ErrorGroup.project_id == project_id)
        .order_by(models.ErrorGroup.occurrences.desc())
        .all()
    )
    return [
        {
            "id": g.id,
            "title": g.title,
            "occurrences": g.occurrences,
            "affected_users": g.affected_users,
            "first_seen": g.first_seen,
            "last_seen": g.last_seen,
            "issue_id": g.issue_id,
        }
        for g in groups
    ]


# ---------------- Analytics ----------------

@app.get("/projects/{project_id}/analytics")
def analytics(project_id: str, db: Session = Depends(get_db)):
    issues = db.query(models.Issue).filter(models.Issue.project_id == project_id).all()
    by_severity = {}
    by_component = {}
    open_count = 0
    resolved_count = 0
    for i in issues:
        by_severity[i.severity] = by_severity.get(i.severity, 0) + 1
        comp = i.component or "Unassigned"
        by_component[comp] = by_component.get(comp, 0) + 1
        if i.status in ("resolved", "closed"):
            resolved_count += 1
        else:
            open_count += 1
    return {
        "total_issues": len(issues),
        "open": open_count,
        "resolved": resolved_count,
        "by_severity": by_severity,
        "by_component": by_component,
    }


@app.get("/health")
def health():
    return {"status": "ok"}
