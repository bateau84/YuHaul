-- Saved playlist list (ADR-039, ARS-001 GET /api/playlists). At most one copy
-- of the connected account's playlist list, owned by the authorization it was
-- fetched under. GET /api/playlists only reads it; POST /api/playlists/refresh
-- is the only writer. fetched_at is the UTC time the last page succeeded, as
-- RFC 3339 with nanoseconds; the copy is served only for 30 days after it.
-- playlists is a JSON array of {"playlist_id","playlist_name"} in upstream
-- page and item order.
CREATE TABLE saved_playlist_list (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    authorization_id TEXT NOT NULL CHECK (authorization_id <> ''),
    fetched_at       TEXT NOT NULL,
    playlists        TEXT NOT NULL CHECK (json_valid(playlists) AND json_type(playlists) = 'array')
);
