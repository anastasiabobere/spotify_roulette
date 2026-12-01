// Game screen. The server decides rounds and timing; this page polls
// /api/game/state every second and renders whatever phase the game is in.
const roomNumber = window.location.pathname.split("/")[2];
const user = JSON.parse(localStorage.getItem("userData") || "null");
const myId = user?.id ? String(user.id) : null;

const $ = (id) => document.getElementById(id);
const els = {
  image: $("song-image"),
  title: $("song-title"),
  artist: $("song-artist"),
  playBtn: $("play-btn"),
  timer: $("round-timer"),
  round: $("current-round"),
  total: $("total-rounds"),
  score: $("current-score"),
  status: $("game-status"),
  players: $("players"),
  end: $("end-controls"),
};

if (!myId) {
  alert("Log in with Spotify first.");
  window.location.href = "/";
}

let sessionId = null;
let roundIndex = null;
let phase = null;
let pendingPick = null; // guess sent but not yet confirmed by the server
let leaderboardShownFor = null;

// ---------- Spotify embed player ----------
// Spotify removed 30s preview URLs from the API, so we play songs through
// the official embed player (https://developer.spotify.com/documentation/embeds).
let embedController = null;
let embedReady = null;
const embedApiReady = new Promise((resolve) => {
  window.onSpotifyIframeApiReady = resolve;
});

function playTrack(trackId) {
  const uri = `spotify:track:${trackId}`;
  if (!embedReady) {
    embedReady = embedApiReady.then(
      (IFrameAPI) =>
        new Promise((resolve) => {
          IFrameAPI.createController(
            $("embed-target"),
            { uri, width: "100%", height: 80 },
            (controller) => {
              embedController = controller;
              resolve(controller);
            },
          );
        }),
    );
  }
  embedReady.then((controller) => {
    controller.loadUri(uri);
    // Browsers block autoplay until the user has clicked something;
    // the "Play song" button is there for that first click.
    controller.play();
  });
}

function stopTrack() {
  embedController?.pause();
}

els.playBtn.addEventListener("click", () => embedController?.play());

// ---------- Rendering ----------
function renderPlayers(state) {
  const owners = state.current?.owners || [];
  const picked = state.myGuess?.guessedUserId || pendingPick;
  const locked = state.phase !== "guessing" || Boolean(picked);

  els.players.classList.toggle("locked", locked);
  els.players.innerHTML = "";
  state.players.forEach((p) => {
    const div = document.createElement("div");
    div.className = "player";
    if (p.id === picked) div.classList.add("picked");
    if (state.phase === "reveal") {
      if (owners.includes(p.id)) div.classList.add("owner");
      else if (p.id === picked) div.classList.add("wrong");
    }

    const name = document.createElement("h3");
    name.textContent =
      (p.id === state.hostId ? "👑 " : "") + p.name + (p.id === myId ? " (you)" : "");
    div.appendChild(name);

    if (state.phase === "guessing" && state.guessedBy?.includes(p.id)) {
      const mark = document.createElement("span");
      mark.className = "guessed-mark";
      mark.textContent = "✓ guessed";
      div.appendChild(mark);
    }

    if (!locked) div.addEventListener("click", () => guess(p.id, state));
    els.players.appendChild(div);
  });
}

function nameOf(state, id) {
  return state.players.find((p) => p.id === id)?.name || id;
}

function renderRound(state) {
  const song = state.current;
  els.round.textContent = state.currentIndex + 1;
  els.total.textContent = state.total;
  els.title.textContent = song.name;
  els.artist.textContent = song.artists;
  if (song.cover) {
    els.image.src = song.cover;
    els.image.style.display = "";
  } else {
    els.image.style.display = "none";
  }

  if (state.phase === "guessing") {
    els.timer.textContent = `⏱ ${state.secondsLeft}s`;
    const picked = state.myGuess?.guessedUserId || pendingPick;
    els.status.textContent = picked
      ? `You picked ${nameOf(state, picked)} — waiting for others (${state.guessedCount}/${state.players.length})`
      : "Whose song is this? Tap a player.";
  } else {
    els.timer.textContent = "";
    const owners = (song.owners || []).map((id) => nameOf(state, id));
    let text = `It was ${owners.join(" & ")}'s song!`;
    if (state.myGuess) text += state.myGuess.correct ? " ✅ +1" : " ❌";
    else text += " (you didn't guess)";
    els.status.textContent = text;
  }

  renderPlayers(state);
}

async function renderLeaderboard(state) {
  if (leaderboardShownFor === state.sessionId) return;
  leaderboardShownFor = state.sessionId;
  stopTrack();

  els.title.textContent = "Game over!";
  els.artist.textContent = "";
  els.image.style.display = "none";
  els.timer.textContent = "";
  els.status.textContent = "Final leaderboard";

  const res = await fetch(`/api/game/leaderboard/${roomNumber}`);
  const data = await res.json();
  els.players.classList.add("locked");
  els.players.innerHTML = "";
  (data.leaderboard || []).forEach((row, i) => {
    const div = document.createElement("div");
    div.className = "player";
    const h = document.createElement("h3");
    const medal = ["🥇", "🥈", "🥉"][i] || `${i + 1}.`;
    h.textContent = `${medal} ${row.name}: ${row.score} point${row.score === 1 ? "" : "s"}`;
    div.appendChild(h);
    els.players.appendChild(div);
  });

  els.end.innerHTML = "";
  if (myId === state.hostId) {
    const again = document.createElement("button");
    again.className = "btn-green";
    again.textContent = "Play again";
    again.onclick = playAgain;
    els.end.appendChild(again);
  } else {
    const wait = document.createElement("p");
    wait.textContent = "The host can start another game.";
    els.end.appendChild(wait);
  }
  const home = document.createElement("button");
  home.className = "btn-blue";
  home.textContent = "Back home";
  home.onclick = () => (window.location.href = "/");
  els.end.appendChild(home);
}

// ---------- Actions ----------
async function guess(guessedUserId, state) {
  if (pendingPick || state.myGuess) return;
  pendingPick = guessedUserId;
  renderRound({ ...state });
  try {
    const res = await fetch("/api/game/guess", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomNumber,
        userId: myId,
        guessedUserId,
        round: state.currentIndex,
      }),
    });
    const data = await res.json();
    if (!data.success) {
      pendingPick = null;
      if (data.message) els.status.textContent = data.message;
    }
  } catch (err) {
    pendingPick = null;
    console.error("Failed to submit guess", err);
  }
  poll();
}

async function playAgain() {
  const res = await fetch("/start-game", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomNumber, userId: myId }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) alert(data.error || "Couldn't restart the game");
  poll();
}

async function updateScore() {
  try {
    const res = await fetch(`/api/game/leaderboard/${roomNumber}`);
    const data = await res.json();
    const me = (data.leaderboard || []).find((r) => String(r.user_id) === myId);
    els.score.textContent = me ? me.score : 0;
  } catch {}
}

// ---------- Polling loop ----------
let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const res = await fetch(
      `/api/game/state/${roomNumber}?userId=${encodeURIComponent(myId)}`,
    );
    if (res.status === 404) {
      els.title.textContent = "Waiting for the game to start…";
      return;
    }
    const state = await res.json();
    if (!state.success) return;

    if (state.sessionId !== sessionId) {
      // New game (first load or "play again")
      sessionId = state.sessionId;
      roundIndex = null;
      els.end.innerHTML = "";
    }

    if (state.phase === "finished") {
      phase = "finished";
      await updateScore();
      return renderLeaderboard(state);
    }

    if (state.currentIndex !== roundIndex) {
      roundIndex = state.currentIndex;
      pendingPick = null;
      playTrack(state.current.trackId);
    }
    if (state.myGuess) pendingPick = null;
    if (phase !== state.phase && state.phase === "reveal") updateScore();
    phase = state.phase;

    renderRound(state);
  } catch (err) {
    console.error("Error fetching game state:", err);
  } finally {
    polling = false;
  }
}

poll();
updateScore();
setInterval(poll, 1000);
