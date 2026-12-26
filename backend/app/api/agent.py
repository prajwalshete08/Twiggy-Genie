import json

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.genie import ChatTurnMessage, stream_genie_turn
from app.api.deps import get_current_user
from app.db.models import User
from app.db.session import get_db

router = APIRouter(prefix="/agent", tags=["agent"])


class GenieChatRequest(BaseModel):
    """Payload for multi-turn Genie chat."""

    message: str = Field(min_length=1, max_length=4000)
    history: list[ChatTurnMessage] = Field(default_factory=list, max_length=40)


@router.post("/chat")
async def chat_stream(
    payload: GenieChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """Stream Genie agent tool traces and final response over Server-Sent Events."""

    async def event_generator():
        async for event in stream_genie_turn(
            db,
            current_user,
            payload.message,
            history=payload.history,
        ):
            yield f"data: {json.dumps(event)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )
