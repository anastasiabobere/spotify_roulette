import { db } from "./db.js";
import { parseList } from "./util.js";

const joinRoom = async (req, res) => {
  const { roomNumber, userID } = req.body;

  if (!roomNumber || !userID) {
    return res.status(400).json({
      success: false,
      message: "Room number and user ID are required.",
    });
  }

  try {
    const [rows] = await db.query(
      "SELECT hosts_id, participants FROM rooms WHERE room_number = ?",
      [String(roomNumber).trim()],
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "Room not found." });
    }

    const room = rows[0];
    const participants = parseList(room.participants);
    const id = String(userID);

    if (id !== String(room.hosts_id) && !participants.includes(id)) {
      participants.push(id);
      await db.query("UPDATE rooms SET participants = ? WHERE room_number = ?", [
        JSON.stringify(participants),
        String(roomNumber).trim(),
      ]);
    }

    res.status(200).json({
      success: true,
      roomUrl: `/room/${String(roomNumber).trim()}`,
    });
  } catch (error) {
    console.error("Error in joinRoom function:", error);
    res.status(500).json({
      success: false,
      message: error.message || "An unexpected server error occurred.",
    });
  }
};

export { joinRoom };
