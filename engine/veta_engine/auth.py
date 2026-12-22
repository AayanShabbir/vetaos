import json
import os
import time
from typing import Dict, Any, Optional, Set
from pydantic import BaseModel, Field

class SessionIdentity(BaseModel):
    session_id: str
    principal_id: str
    role: str = "engineer"
    allowed_workspaces: Set[str] = Field(default_factory=set)
    expires_at: float
    is_active: bool = True

    def is_expired(self) -> bool:
        return time.time() > self.expires_at

    def can_access_workspace(self, workspace_id: str) -> bool:
        if not self.is_active or self.is_expired():
            return False
        # Wildcard or exact workspace check
        return "*" in self.allowed_workspaces or workspace_id in self.allowed_workspaces

class VetaSessionService:
    """
    Session verification and principal resolution service.
    Validates session tokens, resolves principals, and enforces workspace ACLs.
    """
    def __init__(self):
        self._sessions: Dict[str, SessionIdentity] = {}
        self._seed_env_sessions()

    def _seed_env_sessions(self):
        raw = os.getenv("VETA_ENGINE_SESSIONS")
        if not raw:
            return
        for session in json.loads(raw):
            self.register_session(
                token=session["token"],
                principal_id=session["principal_id"],
                role=session["role"],
                allowed_workspaces=set(session["allowed_workspaces"]),
                expires_at=session["expires_at"],
            )

    def register_session(
        self,
        token: str,
        principal_id: str,
        role: str,
        allowed_workspaces: Set[str],
        expires_at: float,
        is_active: bool = True
    ) -> SessionIdentity:
        identity = SessionIdentity(
            session_id=token,
            principal_id=principal_id,
            role=role,
            allowed_workspaces=allowed_workspaces,
            expires_at=expires_at,
            is_active=is_active
        )
        self._sessions[token] = identity
        return identity

    def verify_token(self, token: str) -> Optional[SessionIdentity]:
        identity = self._sessions.get(token)
        if not identity:
            return None
        return identity
