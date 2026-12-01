import express from "express";
import { db } from "../server/db.js";
import { parseJson, roomPlayers } from "../server/util.js";

// Round timing is decided by the server so every player sees the same thing.
export const GUESS_SECONDS = 20;
export const REVEAL_SECONDS = 6;

const router = express.Router();

async function loadSession(roomNumber) {
  const [rows] = await db.query(
    `SELECT songs, current_index, total,
            UNIX_TIMESTAMP(started_at) AS session_id,
            UNIX_TIMESTAMP() - UNIX_TIMESTAMP(COALESCE(round_started_at, started_at)) AS elapsed
     FROM game_sessions WHERE room_number = ?`,
    [roomNumber],
  );
  if (!rows.length) return null;
  const s = rows[0];
  const songs = parseJson(s.songs, []);
  return {
    songs,
    index: s.current_index || 0,
    total: Math.min(s.total || songs.length, songs.length),
    sessionId: String(s.session_id),
    elapsed: Number(s.elapsed) || 0,
  };
}

async function loadPlayers(roomNumber) {
  const [roomRows] = await db.query(
    "SELECT hosts_id, participants FROM rooms WHERE room_number = ?",
    [roomNumber],
  );
  if (!roomRows.length) return { hostId: null, players: [] };
  const ids = roomPlayers(roomRows[0]);
  const names = await displayNames(ids);
  return {
    hostId: String(roomRows[0].hosts_id),
    players: ids.map((id) => ({ id, name: names[id] || id })),
  };
}

export async function displayNames(ids) {
  if (!ids.length) return {};
  const [rows] = await db.query(
    `SELECT userId, displayName FROM users WHERE userId IN (${ids
      .map(() => "?")
      .join(",")})`,
    ids,
  );
  return Object.fromEntries(rows.map((r) => [String(r.userId), r.displayName]));
}

async function guessCount(roomNumber, index) {
  const [[row]] = await db.query(
    "SELECT COUNT(*) AS n FROM game_guesses WHERE room_number = ? AND round_index = ?",
    [roomNumber, index],
  );
  return Number(row.n);
}

// Move the game forward if time is up (or everyone has guessed).
// The `WHERE current_index = ?` makes this safe when many players poll at once.
async function advanceIfNeeded(roomNumber, session, playerCount) {
  if (session.index >= session.total) return false;

  if (session.elapsed < GUESS_SECONDS && playerCount > 0) {
    const guessed = await guessCount(roomNumber, session.index);
    if (guessed >= playerCount) {
      await db.query(
        `UPDATE game_sessions SET round_started_at = NOW() - INTERVAL ? SECOND
         WHERE room_number = ? AND current_index = ?`,
        [GUESS_SECONDS, roomNumber, session.index],
      );
      return true;
    }
  }

  if (session.elapsed >= GUESS_SECONDS + REVEAL_SECONDS) {
    await db.query(
      `UPDATE game_sessions SET current_index = current_index + 1, round_started_at = NOW()
       WHERE room_number = ? AND current_index = ?`,
      [roomNumber, session.index],
    );
    return true;
  }
  return false;
}

// GET /api/game/state/:roomNumber?userId=...
router.get("/state/:roomNumber", async (req, res) => {
  const { roomNumber } = req.params;
  const userId = req.query.userId ? String(req.query.userId) : null;
  try {
    let session = await loadSession(roomNumber);
    if (!session) {
      return res.status(404).json({ success: false, message: "Game not started yet" });
    }
    const { hostId, players } = await loadPlayers(roomNumber);

    if (await advanceIfNeeded(roomNumber, session, players.length)) {
      session = await loadSession(roomNumber);
    }

    const base = {
      success: true,
      sessionId: session.sessionId,
      hostId,
      players,
      currentIndex: session.index,
      total: session.total,
      guessSeconds: GUESS_SECONDS,
    };

    if (session.index >= session.total) {
      return res.json({ ...base, phase: "finished" });
    }

    const song = session.songs[session.index];
    const reveal = session.elapsed >= GUESS_SECONDS;
    const phase = reveal ? "reveal" : "guessing";
    const secondsLeft = reveal
      ? GUESS_SECONDS + REVEAL_SECONDS - session.elapsed
      : GUESS_SECONDS - session.elapsed;

    const [guessRows] = await db.query(
      "SELECT user_id, guessed_user_id, correct FROM game_guesses WHERE room_number = ? AND round_index = ?",
      [roomNumber, session.index],
    );
    const mine = guessRows.find((g) => String(g.user_id) === userId);

    res.json({
      ...base,
      phase,
      secondsLeft: Math.max(0, secondsLeft),
      current: {
        trackId: song.trackId,
        name: song.name,
        artists: song.artists,
        cover: song.cover,
        // Only reveal whose song it is once guessing is over
        owners: reveal ? song.owners : undefined,
      },
      guessedCount: guessRows.length,
      guessedBy: guessRows.map((g) => String(g.user_id)),
      myGuess: mine
        ? {
            guessedUserId: String(mine.guessed_user_id),
            correct: reveal ? Boolean(mine.correct) : undefined,
          }
        : null,
    });
  } catch (err) {
    console.error("Error getting game state:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// POST /api/game/guess  { roomNumber, userId, guessedUserId, round }
router.post("/guess", async (req, res) => {
  try {
    const { roomNumber, userId, guessedUserId, round } = req.body;
    if (!roomNumber || !userId || !guessedUserId) {
      return res.status(400).json({ success: false, message: "Missing fields" });
    }

    const session = await loadSession(roomNumber);
    if (!session) return res.status(404).json({ success: false, message: "No game" });

    if (session.index >= session.total) {
      return res.json({ success: false, message: "The game is over" });
    }
    if (round != null && Number(round) !== session.index) {
      return res.json({ success: false, message: "That round is already over" });
    }
    if (session.elapsed >= GUESS_SECONDS) {
      return res.json({ success: false, message: "Time's up for this round" });
    }

    const [[scoreRow]] = await db.query(
      "SELECT 1 AS ok FROM game_scores WHERE room_number = ? AND user_id = ?",
      [roomNumber, String(userId)],
    );
    if (!scoreRow) {
      return res.status(403).json({ success: false, message: "You're not in this game" });
    }

    const song = session.songs[session.index];
    // If the song is in several players' top tracks, any of them is correct.
    const correct = (song.owners || []).includes(String(guessedUserId));

    const [result] = await db.query(
      `INSERT IGNORE INTO game_guesses (room_number, round_index, user_id, guessed_user_id, correct)
       VALUES (?, ?, ?, ?, ?)`,
      [roomNumber, session.index, String(userId), String(guessedUserId), correct],
    );
    if (result.affectedRows === 0) {
      return res.json({ success: false, message: "You already guessed this round" });
    }
    if (correct) {
      await db.query(
        "UPDATE game_scores SET score = score + 1 WHERE room_number = ? AND user_id = ?",
        [roomNumber, String(userId)],
      );
    }
    res.json({ success: true });
  } catch (err) {
    console.error("Error submitting guess:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET /api/game/leaderboard/:roomNumber
router.get("/leaderboard/:roomNumber", async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT s.user_id, s.score, COALESCE(u.displayName, s.user_id) AS name
       FROM game_scores s LEFT JOIN users u ON u.userId = s.user_id
       WHERE s.room_number = ? ORDER BY s.score DESC`,
      [req.params.roomNumber],
    );
    res.json({ success: true, leaderboard: rows });
  } catch (err) {
    console.error("Error getting leaderboard:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

export default router;
