"""
AI triage + duplicate-verification engine.

Set ANTHROPIC_API_KEY in your environment / .env to enable real AI
suggestions. Without a key, both functions fall back to a simple
heuristic so the rest of the app still runs end-to-end for a demo.
"""
import os
import json
import re
from typing import List, Dict, Any

from sqlalchemy.orm import Session

import models

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")

TRIAGE_SYSTEM_PROMPT = """You are a bug triage assistant for a software engineering team.
Given a bug report (title + description, and optionally a stack trace),
output ONLY a JSON object with this exact shape, no prose, no markdown fences:

{
  "severity": "LOW|MEDIUM|HIGH|CRITICAL",
  "priority": "P0|P1|P2|P3",
  "component": "short component guess, e.g. Authentication, Payments, UI",
  "labels": ["short", "lowercase", "tags"],
  "suggested_team": "short team name guess",
  "potential_root_cause": "one or two sentence hypothesis",
  "confidence": 0.0-1.0,
  "reasoning": "one or two sentences explaining the above, for a human reviewer"
}

Be conservative with confidence when the report is vague. Never invent
specifics (file names, line numbers) you cannot infer from the text."""


def _fallback_triage(title: str, description: str) -> Dict[str, Any]:
    """Heuristic fallback when no ANTHROPIC_API_KEY is configured."""
    text = f"{title} {description}".lower()
    severity = "HIGH" if any(w in text for w in ["crash", "down", "data loss", "security"]) else "MEDIUM"
    priority = "P1" if severity == "HIGH" else "P2"
    component = "Unknown"
    for guess in ["payment", "auth", "login", "checkout", "ui", "api", "database"]:
        if guess in text:
            component = guess.capitalize()
            break
    return {
        "severity": severity,
        "priority": priority,
        "component": component,
        "labels": [w for w in ["bug", component.lower()] if w],
        "suggested_team": "Unassigned",
        "potential_root_cause": "Not enough information — AI key not configured, heuristic fallback used.",
        "confidence": 0.35,
        "reasoning": "Heuristic keyword-based fallback (no ANTHROPIC_API_KEY set).",
    }


def run_ai_triage(title: str, description: str, stack_trace: str = "") -> Dict[str, Any]:
    if not ANTHROPIC_API_KEY:
        return _fallback_triage(title, description)

    try:
        import anthropic
        client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
        user_content = f"Title: {title}\nDescription: {description}"
        if stack_trace:
            user_content += f"\nStack trace:\n{stack_trace[:2000]}"

        resp = client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=500,
            system=TRIAGE_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": user_content}],
        )
        raw = "".join(b.text for b in resp.content if b.type == "text")
        raw = re.sub(r"^```json|```$", "", raw.strip(), flags=re.MULTILINE).strip()
        data = json.loads(raw)
        return data
    except Exception as e:
        fallback = _fallback_triage(title, description)
        fallback["reasoning"] = f"AI call failed ({e}); heuristic fallback used."
        return fallback


def find_duplicate_candidates(db: Session, project_id: str, title: str, description: str, limit: int = 5) -> List[Dict[str, Any]]:
    """
    MVP duplicate detection: naive keyword/text overlap over open issues
    in the same project (no external vector DB needed to run).

    Production note: replace this with pgvector cosine similarity over
    an `embedding` column on `issues` (see /database/schema.sql), using
    an embeddings API to vectorize title+description. Keep an LLM
    verification step ONLY for the top-K candidates above a similarity
    threshold — never embed+LLM-verify against the whole table.
    """
    candidates = (
        db.query(models.Issue)
        .filter(models.Issue.project_id == project_id, models.Issue.status != "closed")
        .all()
    )
    query_words = set(re.findall(r"[a-z0-9]+", (title + " " + description).lower()))
    scored = []
    for issue in candidates:
        issue_words = set(re.findall(r"[a-z0-9]+", (issue.title + " " + (issue.description or "")).lower()))
        if not issue_words or not query_words:
            continue
        overlap = len(query_words & issue_words) / max(1, len(query_words | issue_words))
        if overlap > 0.15:
            scored.append({"issue_id": issue.id, "display_key": issue.display_key, "title": issue.title, "similarity": round(overlap, 2)})
    scored.sort(key=lambda x: x["similarity"], reverse=True)
    return scored[:limit]
