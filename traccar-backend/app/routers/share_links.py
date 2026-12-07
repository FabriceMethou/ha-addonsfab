"""Temporary web links (study idea P6): someone outside the family, a friend
picking you up, follows you on a map for a while.

Security, in plain terms:
* a link is 32 random characters (192 bits); the server keeps only its hash,
  so even the database cannot give it away;
* it lasts at most 24 hours and its owner can stop it at any time;
* the page shows a first name and the latest position on a map: no
  history, no places, no battery, nobody else from the family;
* a bubble (P1) applies to it like to the family;
* nothing caches it (Cloudflare included), search engines are told not to
  index it, and the page sends no referrer to the map;
* visits are rate-limited per address.
"""
import html
import secrets
from datetime import timedelta

import aiosqlite
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from app import bubbles
from app.alerts import display_name
from app.auth import require_session
from app.database import _connect, get_device_state, hash_token, iso, utcnow
from app.engine import parse_time
from app.rate_limit import RateLimiter

router = APIRouter()

MAX_HOURS = 24
MAX_OPEN_LINKS = 5
REFRESH_SECONDS = 30
page_limiter = RateLimiter(max_calls=30, window=60)


class ShareLinkIn(BaseModel):
    hours: int = Field(..., ge=1, le=MAX_HOURS)
    label: str | None = Field(None, max_length=40)


async def _open_links(device_id: int) -> list[dict]:
    async with _connect() as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT id, label, created_at, expires_at FROM share_links"
            " WHERE device_id = ? AND expires_at > ? ORDER BY expires_at",
            (device_id, iso(utcnow())),
        ) as cur:
            return [dict(row) async for row in cur]


@router.get("/share-links")
async def list_links(session: dict = Depends(require_session)) -> list[dict]:
    return await _open_links(session["traccar_device_id"])


@router.post("/share-links", status_code=201)
async def create_link(body: ShareLinkIn, session: dict = Depends(require_session)) -> dict:
    device_id = session["traccar_device_id"]
    if len(await _open_links(device_id)) >= MAX_OPEN_LINKS:
        raise HTTPException(status_code=409, detail="Stop one of your links first")
    token = secrets.token_urlsafe(24)
    now = utcnow()
    expires = now + timedelta(hours=body.hours)
    label = (body.label or "").strip() or None
    async with _connect() as db:
        cur = await db.execute(
            "INSERT INTO share_links (device_id, token_hash, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
            (device_id, hash_token(token), label, iso(now), iso(expires)),
        )
        await db.commit()
    # The token is given once, here: the server cannot show it again.
    return {"id": cur.lastrowid, "label": label, "expires_at": iso(expires), "path": f"/s/{token}"}


@router.delete("/share-links/{link_id}", status_code=204)
async def stop_link(link_id: int, session: dict = Depends(require_session)) -> None:
    async with _connect() as db:
        cur = await db.execute(
            "DELETE FROM share_links WHERE id = ? AND device_id = ?", (link_id, session["traccar_device_id"])
        )
        await db.commit()
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="No such link")


_HEADERS = {
    "Cache-Control": "no-store, private",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-src https://www.openstreetmap.org",
}


def _page(title: str, body: str, refresh: bool) -> HTMLResponse:
    meta = f'<meta http-equiv="refresh" content="{REFRESH_SECONDS}">' if refresh else ""
    return HTMLResponse(
        f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">{meta}
<meta name="robots" content="noindex, nofollow"><title>{html.escape(title)}</title>
<style>body{{font-family:system-ui,sans-serif;margin:0;padding:16px;color:#1b1b1f}}
iframe{{width:100%;height:70vh;border:0;border-radius:12px}}p{{margin:6px 0}}.muted{{color:#5f5f66}}</style>
</head><body>{body}</body></html>""",
        headers=_HEADERS,
        status_code=200 if refresh else 404,
    )


def _ended() -> HTMLResponse:
    return _page("Link ended", "<h2>This link has ended</h2>"
                 "<p class='muted'>Ask for a new one if you still need it.</p>", refresh=False)


@router.get("/s/{token}", response_class=HTMLResponse, dependencies=[Depends(page_limiter)])
async def shared_page(token: str) -> HTMLResponse:
    async with _connect() as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM share_links WHERE token_hash = ? AND expires_at > ?", (hash_token(token), iso(utcnow()))
        ) as cur:
            link = await cur.fetchone()
    if link is None:
        return _ended()
    device_id = link["device_id"]
    first_name = (await display_name(device_id)).split(" ")[0]
    name = html.escape(first_name)
    until = parse_time(link["expires_at"])
    ends = f"<p class='muted'>This link stops working at {until:%H:%M} UTC. The page updates by itself.</p>"
    state = await get_device_state(device_id) or {}
    lat, lon = state.get("last_latitude"), state.get("last_longitude")
    if lat is None or lon is None:
        return _page(f"{first_name}", f"<h2>{name}</h2><p>No position yet.</p>{ends}", refresh=True)
    rough = await bubbles.get(device_id)
    if rough:
        lat, lon = bubbles.blur(lat, lon)
    seen = parse_time(state.get("last_fix_time"))
    minutes = int((utcnow() - seen).total_seconds() // 60) if seen else None
    when = ("just now" if minutes is not None and minutes < 2
            else f"{minutes} min ago" if minutes is not None and minutes < 120
            else f"at {seen:%H:%M} UTC" if seen else "")
    pad = 0.02 if rough else 0.006
    bbox = f"{lon - pad:.5f},{lat - pad:.5f},{lon + pad:.5f},{lat + pad:.5f}"
    marker = f"&amp;marker={lat:.5f},{lon:.5f}"
    note = "<p class='muted'>Only the area is shown right now, not the exact place.</p>" if rough else ""
    body = (f"<h2>Where {name} is</h2><p>Updated {when}.</p>{note}"
            f"<iframe referrerpolicy='no-referrer' title='Map' "
            f"src='https://www.openstreetmap.org/export/embed.html?bbox={bbox}&amp;layer=mapnik{marker}'></iframe>"
            f"{ends}")
    return _page(f"Where {first_name} is", body, refresh=True)
