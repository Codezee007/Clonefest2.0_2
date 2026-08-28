from typing import Optional, List, Dict, Any
from pydantic import BaseModel


class ProjectCreate(BaseModel):
    name: str
    key: str
    description: str = ""


class ProjectOut(BaseModel):
    id: str
    name: str
    key: str
    description: str

    class Config:
        from_attributes = True


class IssueCreate(BaseModel):
    project_id: str
    title: str
    description: str = ""
    reporter_email: Optional[str] = None
    use_ai_suggestions: bool = True


class IssueUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    severity: Optional[str] = None
    priority: Optional[str] = None
    component: Optional[str] = None
    labels: Optional[List[str]] = None
    assignee_id: Optional[str] = None


class IssueOut(BaseModel):
    id: str
    display_key: Optional[str]
    project_id: str
    title: str
    description: str
    status: str
    severity: str
    priority: str
    component: str
    labels: List[str]
    source: str
    ai_confidence: Optional[float]
    ai_reasoning: Optional[str]
    ai_root_cause: Optional[str]
    duplicate_of: Optional[str]

    class Config:
        from_attributes = True


class CommentCreate(BaseModel):
    body: str
    author_email: Optional[str] = None


class ErrorEventIn(BaseModel):
    """Payload shape the SDK sends to POST /ingest/error"""
    api_key: str
    exception_type: str
    message: str
    stack_trace: str = ""
    endpoint: Optional[str] = None
    environment: str = "production"
    app_version: Optional[str] = None
    user_hash: Optional[str] = None
    metadata: Dict[str, Any] = {}


class AITriageResult(BaseModel):
    severity: str
    priority: str
    component: str
    labels: List[str]
    suggested_team: str
    potential_root_cause: str
    confidence: float
    reasoning: str
    duplicate_candidates: List[Dict[str, Any]] = []
