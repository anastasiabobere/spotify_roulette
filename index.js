import dotenv from "dotenv";
import express from "express";
import querystring from "querystring";
import cookieParser from "cookie-parser";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import { createRoom } from "./server/createRoom.js";
import { joinRoom } from "./server/joinRoom.js";
import { db, initializeDatabase } from "./server/db.js";
import { exchangeCode, getMe, getTopTracks } from "./server/spotify.js";
import roomRouter from "./routes/room.js";
import gameRouter from "./routes/game.js";
import { startGame } from "./routes/startGame.js";
import { gameStatus } from "./routes/gameStatus.js";
dotenv.config();

const port = process.env.PORT || 5500;
// Spotify no longer accepts "localhost" redirect URIs — it must be the loopback IP.
// This exact URI must be listed in your app's settings in the Spotify Developer Dashboard.
const redirect_uri =
  process.env.REDIRECT_URI || `http://127.0.0.1:${port}/callback`;
const stateKey = "spotify_auth_state";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// How many top tracks to load per player, and over what period.
// short_term ≈ last 4 weeks, medium_term ≈ 6 months, long_term ≈ 1 year
const TOP_TRACKS_COUNT = 100;
const TOP_TRACKS_RANGE = "short_term";

const app = express();
await initializeDatabase();

// The login cookie and localStorage are per-host, so keep everyone on the same
// host as the Spotify redirect URI (e.g. localhost → 127.0.0.1).
const canonicalHost = new URL(redirect_uri).host;
app.use((req, res, next) => {
  if (req.hostname === "localhost" && canonicalHost.startsWith("127.0.0.1")) {
    return res.redirect(`http://${canonicalHost}${req.originalUrl}`);
  }
  next();
});

app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/login", (req, res) => {
  const state = crypto.randomBytes(12).toString("hex");
  res.cookie(stateKey, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.secure || req.headers["x-forwarded-proto"] === "https",
  });
  res.redirect(
    "https://accounts.spotify.com/authorize?" +
      querystring.stringify({
        response_type: "code",
        client_id: process.env.CLIENT_ID,
        scope: "user-top-read",
        redirect_uri,
        state,
        show_dialog: "true",
      }),
  );
});

app.get("/callback", async (req, res) => {
  const { code, state, error } = req.query;
  const storedState = req.cookies?.[stateKey];

  if (error) {
    return res.redirect("/#" + querystring.stringify({ error }));
  }
  if (!state || state !== storedState) {
    return res.redirect("/#" + querystring.stringify({ error: "state_mismatch" }));
  }
  res.clearCookie(stateKey);

  try {
    const { access_token } = await exchangeCode(code, redirect_uri);
    const me = await getMe(access_token);
    const displayName = me.display_name || me.id;
    const songs = await getTopTracks(access_token, TOP_TRACKS_COUNT, TOP_TRACKS_RANGE);
    console.log(`Logged in ${displayName} (${me.id}) with ${songs.length} top tracks`);

    await db.query(
      `INSERT INTO users (userId, accessToken, displayName) VALUES (?, NULL, ?)
       ON DUPLICATE KEY UPDATE displayName = VALUES(displayName), accessToken = NULL`,
      [me.id, displayName],
    );

    // Refresh the player's songs on every login so they are always current.
    await db.query("DELETE FROM tracks WHERE userId = ?", [me.id]);
    if (songs.length) {
      await db.query(
        "INSERT IGNORE INTO tracks (userId, songId, name, artists, cover) VALUES ?",
        [songs.map((s) => [me.id, s.id, s.name.slice(0, 255), s.artists.slice(0, 255), s.cover])],
      );
    }

    res.redirect(
      "/#" +
        querystring.stringify({
          user_id: me.id,
          display_name: displayName,
          track_count: songs.length,
        }),
    );
  } catch (err) {
    console.error("Error during callback processing:", err);
    res.redirect("/#" + querystring.stringify({ error: err.message }));
  }
});

// The logged-in player's own songs (shown on the home page)
app.get("/api/user/:userId/tracks", async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT name, artists, cover FROM tracks WHERE userId = ? ORDER BY id",
      [req.params.userId],
    );
    res.json({ success: true, tracks: rows });
  } catch (err) {
    console.error("Error loading tracks:", err);
    res.status(500).json({ success: false });
  }
});

app.use("/api/room", roomRouter);
app.use("/api/game", gameRouter);
app.post("/create-room", createRoom);
app.post("/join-room", joinRoom);
app.post("/start-game", startGame);
app.get("/game-status", gameStatus);

app.get("/room/:roomNumber", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "room.html"));
});
app.get("/game/:roomNumber", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "game.html"));
});

// On Vercel the app is exported as a serverless function (see api/index.js);
// locally we start a normal server.
if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Spotify Roulette running at http://${canonicalHost}`);
  });
}

export default app;
