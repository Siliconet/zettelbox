from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

class SyncPushItem(BaseModel):
    table: str
    id: str
    base_version: int = 0
    data: Dict[str, Any]

class SyncPushRequest(BaseModel):
    client_id: str
    changes: List[SyncPushItem] = Field(default_factory=list)

class AcceptedItem(BaseModel):
    table: str
    id: str
    version: int
    server_seq: int

class ConflictItem(BaseModel):
    table: str
    id: str
    server_record: Dict[str, Any]

class SyncPushResponse(BaseModel):
    accepted: List[AcceptedItem]
    conflicts: List[ConflictItem]
    server_seq: int

class SyncPullResponse(BaseModel):
    changes: Dict[str, List[Dict[str, Any]]]
    latest_seq: int
    has_more: bool
