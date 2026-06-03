"""Genie Space client — proxies natural-language questions to the configured
Genie Space and normalizes the response (text + optional result table).
"""

from __future__ import annotations

import os
from typing import Any

from db import client

# Genie Space ID from the room URL:
# .../genie/rooms/01f117dad52a14098f4f6b2153480c07
SPACE_ID = os.getenv("GENIE_SPACE_ID", "01f117dad52a14098f4f6b2153480c07")


def _extract_table(w, conversation_id: str, message_id: str) -> dict | None:
    """Best-effort fetch of a query attachment's result rows."""
    try:
        res = w.genie.get_message_query_result(SPACE_ID, conversation_id, message_id)
    except Exception:
        return None
    sr = getattr(res, "statement_response", None)
    if not sr or not sr.manifest or not sr.result:
        return None
    cols = [c.name for c in sr.manifest.schema.columns]
    rows = sr.result.data_array or []
    return {"columns": cols, "rows": rows[:100]}  # cap for display


def ask(message: str, conversation_id: str | None = None) -> dict[str, Any]:
    w = client()
    if conversation_id:
        msg = w.genie.create_message_and_wait(SPACE_ID, conversation_id, message)
    else:
        msg = w.genie.start_conversation_and_wait(SPACE_ID, message)

    conv_id = msg.conversation_id
    msg_id = msg.id
    text_parts: list[str] = []
    table: dict | None = None

    for att in msg.attachments or []:
        if getattr(att, "text", None) and att.text.content:
            text_parts.append(att.text.content)
        if getattr(att, "query", None):
            q = att.query
            if getattr(q, "description", None):
                text_parts.append(q.description)
            if table is None:
                table = _extract_table(w, conv_id, msg_id)

    if not text_parts and getattr(msg, "content", None):
        text_parts.append(msg.content)

    return {
        "conversation_id": conv_id,
        "message_id": msg_id,
        "text": "\n\n".join(text_parts) or "(no response)",
        "table": table,
    }
