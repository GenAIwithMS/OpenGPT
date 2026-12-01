import os

from pydantic import BaseModel, Field
from typing import Annotated, Optional, List, Dict, Any, Literal

# Size limits for request bodies, so one request can't send megabytes of text
# to the model (cost) or the database. Override with env vars if needed.
MAX_MESSAGE_CHARS = int(os.getenv("MAX_MESSAGE_CHARS", "20000"))
MAX_REPORT_CHARS = int(os.getenv("MAX_REPORT_CHARS", "200000"))
MAX_TOOLS = 12   # search/blogs/deep_research and the message box's @ and / picks
MAX_TOOL_CHARS = 200

ToolName = Field(max_length=MAX_TOOL_CHARS)
ID_MAX_CHARS = 64  # UUIDs are 36 characters

ToolList = Optional[List[Annotated[str, ToolName]]]


class ChatRequest(BaseModel):
    """Request model for sending a chat message"""
    
    message: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, description="User message to send to the chatbot")
    thread_id: Optional[str] = Field(None, max_length=ID_MAX_CHARS, description="Thread ID for conversation continuity")
    tools: ToolList = Field(None, max_length=MAX_TOOLS, description="List of tools to use (e.g., ['search', 'blogs'])")


class ChatStreamRequest(BaseModel):
    """Request model for streaming a chat message (sent in the body, not the URL)"""

    message: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, description="User message")
    thread_id: Optional[str] = Field(None, max_length=ID_MAX_CHARS, description="Thread ID; omit to start a new thread")
    tools: ToolList = Field(None, max_length=MAX_TOOLS, description="Tools to use (e.g., ['blogs'])")
    temporary: bool = Field(False, description="If true, the chat is session-only (never persisted)")
    session_id: Optional[str] = Field(None, max_length=ID_MAX_CHARS, description="Client-generated UUID for one temporary chat session")
    model: Optional[str] = Field(None, max_length=200, pattern=r"^[A-Za-z0-9._:/@+-]+$",
                                 description='Model for this reply; empty or "auto" lets Auto pick')


class RegenerateRequest(BaseModel):
    """Request model for regenerating the last AI response"""

    thread_id: str = Field(..., max_length=ID_MAX_CHARS, description="Thread ID for the conversation")
    tools: ToolList = Field(None, max_length=MAX_TOOLS, description="List of tools used (e.g., ['blogs'])")
    model: Optional[str] = Field(None, max_length=200, pattern=r"^[A-Za-z0-9._:/@+-]+$",
                                 description='Model for this reply; empty or "auto" lets Auto pick')


class EditMessageRequest(BaseModel):
    """Request model for editing a previously sent user message"""

    thread_id: str = Field(..., max_length=ID_MAX_CHARS, description="Thread ID for the conversation")
    message: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, description="New (edited) content of the user message")
    index: int = Field(..., ge=0, le=10000, description="0-based index of the human message among human turns")
    tools: ToolList = Field(None, max_length=MAX_TOOLS, description="List of tools used (e.g., ['blogs'])")
    model: Optional[str] = Field(None, max_length=200, pattern=r"^[A-Za-z0-9._:/@+-]+$",
                                 description='Model for this reply; empty or "auto" lets Auto pick')


class ChatResponse(BaseModel):
    """Response model for chat messages"""

    response: str = Field(..., description="AI response message")
    thread_id: str = Field(..., max_length=ID_MAX_CHARS, description="Thread ID for the conversation")
    has_tool_calls: bool = Field(default=False, description="Whether tools were called")


class ThreadResponse(BaseModel):
    """Response model for thread information"""

    thread_id: str = Field(..., description="Unique thread identifier")
    title: str = Field(..., description="Thread title")
    project_id: Optional[str] = Field(None, description="The project the chat is in, if any")
    pinned: bool = Field(False, description="Pinned chats are listed first")


class ThreadListResponse(BaseModel):
    """Response model for list of threads"""

    threads: List[ThreadResponse] = Field(..., description="List of all threads")


class MessageResponse(BaseModel):
    """Response model for individual messages"""

    content: str = Field(..., description="Message content")
    type: str = Field(..., description="Message type (human, ai, tool)")
    tools: Optional[List[str]] = Field(None, description="Tools selected for a human message")
    tool_used: Optional[str] = Field(None, description="Tool that produced an AI message")
    research: Optional[List[Dict[str, Any]]] = Field(None, description="Deep research activity log")
    memory_updated: bool = Field(False, description="This answer saved, changed or deleted a memory")


class ThreadHistoryResponse(BaseModel):
    """Response model for thread conversation history"""

    thread_id: str = Field(..., description="Thread ID")
    messages: List[MessageResponse] = Field(..., description="List of messages in thread")


class UpdateTitleRequest(BaseModel):
    """Request model for updating thread title"""

    title: str = Field(..., min_length=1, max_length=100, description="New title for the thread")


class UpdateReportRequest(BaseModel):
    """Request model for saving an edited deep research report"""

    content: str = Field(..., min_length=1, max_length=MAX_REPORT_CHARS, description="Edited report (markdown)")


class SelectionActionRequest(BaseModel):
    """Run an AI action on a passage selected from a reply (see SelectionActions)."""

    text: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, description="Selected passage")
    action: Literal["improve", "shorten", "tone", "grammar", "explain", "custom"] = Field(
        ..., description="What to do with the passage"
    )
    # For 'custom': the edit instruction. For 'tone': the tone to write in.
    instruction: Optional[str] = Field(None, max_length=2000, description="Custom instruction or tone")


class ReplaceMessageRequest(BaseModel):
    """Replace the content of one saved reply, e.g. after keeping a rewrite."""

    content: str = Field(..., min_length=1, max_length=MAX_REPORT_CHARS, description="New message content (markdown)")


class NewThreadResponse(BaseModel):
    """Response model for creating a new thread"""

    thread_id: str = Field(..., description="Newly created thread ID")
    title: str = Field(default="New Chat", description="Thread title")
    project_id: Optional[str] = Field(None, description="The project the chat was created in")


class NewThreadRequest(BaseModel):
    """Optional body for creating a thread"""

    project_id: Optional[str] = Field(None, max_length=ID_MAX_CHARS, description="Create the chat in this project")


class PDFUploadResponse(BaseModel):
    """Response model for PDF upload"""

    filename: str = Field(..., description="Name of uploaded file")
    documents: int = Field(..., description="Number of documents processed")
    chunks: int = Field(..., description="Number of text chunks created")
    thread_id: str = Field(..., description="Thread ID associated with the document")


class DocumentQueryRequest(BaseModel):
    """Request model for querying uploaded documents"""

    query: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, description="Question to ask about the document")
    thread_id: str = Field(..., max_length=ID_MAX_CHARS, description="Thread ID with uploaded document")


class DocumentQueryResponse(BaseModel):
    """Response model for document queries"""

    answer: str = Field(..., description="Generated answer based on document")
    context: List[str] = Field(..., description="Relevant document excerpts")
    source_file: Optional[str] = Field(None, description="Source document filename")
    thread_id: str = Field(..., description="Thread ID")


class DocumentInfoResponse(BaseModel):
    """Response model for document information"""

    has_document: bool = Field(..., description="Whether thread has a document")
    filename: Optional[str] = Field(None, description="Document filename")
    documents: Optional[int] = Field(None, description="Number of document pages")
    chunks: Optional[int] = Field(None, description="Number of text chunks")
    thread_id: str = Field(..., description="Thread ID")


# ----- Coding agent -----

class ProjectCreateRequest(BaseModel):
    """Create a project folder for the coding agent"""

    name: str = Field(..., min_length=1, max_length=64, description="Folder name inside CODE_PROJECTS_ROOT")


class ProjectOpenRequest(BaseModel):
    """Open an existing folder on this computer as a project"""

    path: str = Field(..., min_length=1, max_length=4096, description="Full folder path, e.g. ~/projects/my-app")


class ProjectResponse(BaseModel):
    """A project folder"""

    id: str = Field(..., description="Project id")
    name: str = Field(..., description="Folder name")
    path: str = Field(..., description="Full folder path")
    exists: bool = Field(..., description="Whether the folder is still there")
    last_opened: Optional[str] = Field(None, description="Last used (ISO 8601, UTC)")


class ProjectListResponse(BaseModel):
    """Project folders, most recently used first"""

    projects: List[ProjectResponse] = Field(..., description="Project folders")
    projects_root: str = Field(..., description="Where New project creates folders")
    can_browse: bool = Field(..., description="Whether folders can be browsed and opened (local API only)")


class CodeSessionCreateRequest(BaseModel):
    """Start a coding session in a project"""

    project: str = Field(..., min_length=1, max_length=64, description="Project id")
    title: Optional[str] = Field(None, max_length=100, description="Session title; the agent names it if omitted")


class CodeSessionTitleRequest(BaseModel):
    """Rename a coding session"""

    title: str = Field(..., min_length=1, max_length=100, description="New title")


class CodeMessageRequest(BaseModel):
    """Send a message to a coding session"""

    text: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS, description="What the coding agent should do")
    model: Optional[str] = Field(None, max_length=200, pattern=r"^[A-Za-z0-9._:/@+-]+$",
                                 description='Model for this reply; empty or "auto" lets Auto pick')


class CodeApprovalReply(BaseModel):
    """Answer an approval request from the coding agent"""

    decision: Literal["once", "always", "reject"] = Field(..., description="once, always (this project), or reject")
    reason: Optional[str] = Field(None, max_length=2000, description="With reject: tell the agent why")
