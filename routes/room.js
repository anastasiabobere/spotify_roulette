import express from "express";
import { db } from "../server/db.js";
import { roomPlayers } from "../server/util.js";
import { displayNames } from "./game.js";

const router = express.Router();

// Display names come from our own DB (saved at login). Spotify no longer lets
// development-mode apps look up other users via GET /v1/users/{id}.
router.get("/:roomNumber", async (req, res) => {
  const { roomNumber } = req.params;
  try {
    const [rows] = await db.query(
      "SELECT hosts_id, participants, game_started FROM rooms WHERE room_number = ?",
      [roomNumber],
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "Room not found" });
    }

    const room = rows[0];
    const ids = roomPlayers(room);
    const names = await displayNames(ids);
    const [trackCounts] = ids.length
      ? await db.query(
          `SELECT userId, COUNT(*) AS n FROM tracks WHERE userId IN (${ids
            .map(() => "?")
            .join(",")}) GROUP BY userId`,
          ids,
        )
      : [[]];
    const counts = Object.fromEntries(
      trackCounts.map((r) => [String(r.userId), Number(r.n)]),
    );

    res.json({
      success: true,
      roomNumber,
      hostId: String(room.hosts_id),
      gameStarted: Boolean(room.game_started),
      players: ids.map((id) => ({
        id,
        name: names[id] || id,
        trackCount: counts[id] || 0,
      })),
    });
  } catch (error) {
    console.error("Error fetching room details:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

export default router;
