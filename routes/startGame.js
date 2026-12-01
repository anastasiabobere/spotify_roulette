import { db } from "../server/db.js";
import { roomPlayers } from "../server/util.js";

export const ROUNDS = 10;

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Pick the songs for a game.
 * - Every song knows ALL players that have it in their top tracks (`owners`),
 *   so if a song is in several people's lists, guessing any of them is correct.
 * - Songs are picked round-robin across players so nobody dominates the game.
 */
export function pickSongs(tracks, players, rounds = ROUNDS) {
  const bySong = new Map();
  for (const t of tracks) {
    if (!bySong.has(t.songId)) {
      bySong.set(t.songId, {
        trackId: t.songId,
        name: t.name,
        artists: t.artists,
        cover: t.cover || "",
        owners: [],
      });
    }
    const song = bySong.get(t.songId);
    const owner = String(t.userId);
    if (!song.owners.includes(owner)) song.owners.push(owner);
  }

  const pools = shuffle(players).map((pid) =>
    shuffle([...bySong.values()].filter((s) => s.owners.includes(pid))),
  );

  const picked = [];
  const used = new Set();
  let progress = true;
  while (picked.length < rounds && progress) {
    progress = false;
    for (const pool of pools) {
      while (pool.length && used.has(pool[pool.length - 1].trackId)) pool.pop();
      const song = pool.pop();
      if (!song) continue;
      used.add(song.trackId);
      picked.push(song);
      progress = true;
      if (picked.length >= rounds) break;
    }
  }
  return shuffle(picked);
}

const startGame = async (req, res) => {
  const { roomNumber, userId } = req.body;
  if (!roomNumber)
    return res.status(400).json({ error: "Room number is required" });

  try {
    const [roomRows] = await db.query(
      "SELECT hosts_id, participants FROM rooms WHERE room_number = ?",
      [roomNumber],
    );
    if (roomRows.length === 0)
      return res.status(404).json({ error: "Room not found" });

    const room = roomRows[0];
    if (userId && String(userId) !== String(room.hosts_id)) {
      return res.status(403).json({ error: "Only the host can start the game" });
    }

    const players = roomPlayers(room);
    const placeholders = players.map(() => "?").join(",");
    const [tracks] = await db.query(
      `SELECT userId, songId, name, artists, cover FROM tracks WHERE userId IN (${placeholders})`,
      players,
    );

    const songs = pickSongs(tracks, players);
    if (songs.length === 0) {
      return res.status(400).json({
        error:
          "No songs found for the players in this room. Everyone needs to log in with Spotify first.",
      });
    }

    await db.query(
      `REPLACE INTO game_sessions (room_number, songs, current_index, total, started_at, round_started_at)
       VALUES (?, ?, 0, ?, NOW(), NOW())`,
      [roomNumber, JSON.stringify(songs), songs.length],
    );
    await db.query("DELETE FROM game_guesses WHERE room_number = ?", [roomNumber]);
    await db.query("DELETE FROM game_scores WHERE room_number = ?", [roomNumber]);
    for (const pid of players) {
      await db.query(
        "INSERT INTO game_scores (room_number, user_id, score) VALUES (?, ?, 0)",
        [roomNumber, pid],
      );
    }
    await db.query(
      "UPDATE rooms SET game_started = TRUE WHERE room_number = ?",
      [roomNumber],
    );

    res.status(200).json({
      success: true,
      message: "Game started",
      redirectUrl: `/game/${roomNumber}`,
    });
  } catch (error) {
    console.error("Error starting game:", error);
    res.status(500).json({ error: "Failed to start game" });
  }
};

export { startGame };
