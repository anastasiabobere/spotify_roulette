// `rooms.participants` is a TEXT column holding a JSON array, but depending on
// how the table was created MySQL may hand it back already parsed. Handle both.
export function parseList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

// Everyone in the room, host first.
export function roomPlayers(room) {
  const ids = parseList(room.participants);
  const host = room.hosts_id ? String(room.hosts_id) : null;
  return host ? [host, ...ids.filter((id) => id !== host)] : ids;
}
