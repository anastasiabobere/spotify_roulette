// Game screen. The server decides rounds and timing; this page polls
// /api/game/state every second and renders whatever phase the game is in.
const roomNumber = window.location.pathname.split("/")[2];
const user = JSON.parse(localStorage.getItem("userData") || "null");
const myId = user?.id ? String(user.id) : null;

const $ = (id) => document.getElementById(id);
const els = {
  hud: $("hud"),
  songCard: $("song-card"),
  image: $("song-image"),
  title: $("song-title"),
  artist: $("song-artist"),
  playBtn: $("play-btn"),
  timer: $("timer"),
  timerBar: $("timer-bar"),
  timerText: $("round-timer"),
  round: $("current-round"),
  total: $("total-rounds"),
  score: $("current-score"),
  status: $("game-status"),
  players: $("players"),
  results: $("results"),
  leaderboard: $("leaderboard"),
  end: $("end-controls"),
};
const RING = 163.36; // circumference of the timer circle (r = 26)

if (!myId) {
  alert("Log in with Spotify first.");
  window.location.href = "/";
}

let sessionId = null;
let roundIndex = null;
let phase = null;
let pendingPick = null; // guess sent but not yet confirmed by the server
let leaderboardShownFor = null;
let lastPlayersKey = "";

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
function nameOf(state, id) {
  return state.players.find((p) => p.id === id)?.name || id;
}

function renderPlayers(state) {
  const owners = state.current?.owners || [];
  const picked = state.myGuess?.guessedUserId || pendingPick;
  const locked = state.phase !== "guessing" || Boolean(picked);

  // Skip re-rendering when nothing visible changed (keeps taps smooth)
  const key = JSON.stringify([state.phase, state.currentIndex, picked, owners, state.guessedBy, state.players]);
  if (key === lastPlayersKey) return;
  lastPlayersKey = key;

  els.players.innerHTML = "";
  state.players.forEach((p) => {
    const guessed = state.phase === "guessing" && state.guessedBy?.includes(p.id);
    const tile = playerTile(p, {
      clickable: true,
      isHost: p.id === state.hostId,
      isMe: p.id === myId,
      badge: guessed ? "✓" : null,
    });
    tile.disabled = locked;
    if (p.id === picked) tile.classList.add("picked");
    if (state.phase === "reveal") {
      if (owners.includes(p.id)) tile.classList.add("owner");
      else if (p.id === picked) tile.classList.add("wrong");
      else tile.classList.add("dimmed");
    }
    if (!locked) tile.addEventListener("click", () => guess(p.id, state));
    els.players.appendChild(tile);
  });
}

function setStatus(text, tone = "") {
  els.status.textContent = text;
  els.status.className = "status" + (tone ? " " + tone : "");
}

function renderTimer(state) {
  if (state.phase === "guessing") {
    els.timer.style.visibility = "";
    els.timerText.textContent = state.secondsLeft;
    const fraction = state.secondsLeft / (state.guessSeconds || 20);
    els.timerBar.style.strokeDashoffset = String(RING * (1 - fraction));
    els.timer.classList.toggle("low", state.secondsLeft <= 5);
  } else {
    els.timer.style.visibility = "hidden";
  }
}

function renderRound(state) {
  const song = state.current;
  els.round.textContent = state.currentIndex + 1;
  els.total.textContent = state.total;
  els.title.textContent = song.name;
  els.artist.textContent = song.artists;
  if (song.cover) els.image.src = song.cover;
  else els.image.removeAttribute("src");

  renderTimer(state);

  if (state.phase === "guessing") {
    const picked = state.myGuess?.guessedUserId || pendingPick;
    setStatus(
      picked
        ? `You picked ${nameOf(state, picked)} · ${state.guessedCount}/${state.players.length} guessed`
        : "Whose song is this?",
      picked ? "muted" : "",
    );
  } else {
    const owners = (song.owners || []).map((id) => nameOf(state, id));
    const whose = `${owners.join(" & ")}'s song`;
    if (!state.myGuess) setStatus(`It was ${whose} · you didn't guess`, "muted");
    else if (state.myGuess.correct) setStatus(`Correct! It was ${whose} · +1`, "good");
    else setStatus(`Nope, it was ${whose}`, "bad");
  }

  renderPlayers(state);
}

function showPlayingView(visible) {
  els.songCard.hidden = !visible;
  els.players.hidden = !visible;
  els.status.hidden = !visible;
  els.timer.style.visibility = visible ? "" : "hidden";
  els.results.hidden = visible;
}

async function renderLeaderboard(state) {
  if (leaderboardShownFor === state.sessionId) return;
  leaderboardShownFor = state.sessionId;
  stopTrack();
  showPlayingView(false);
  els.round.textContent = state.total;
  els.total.textContent = state.total;

  const res = await fetch(`/api/game/leaderboard/${roomNumber}`);
  const data = await res.json();
  els.leaderboard.innerHTML = "";
  (data.leaderboard || []).forEach((row, i) => {
    const li = document.createElement("li");
    li.className = "enter";
    li.style.animationDelay = `${i * 60}ms`;
    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = ["🥇", "🥈", "🥉"][i] || i + 1;
    const name = document.createElement("span");
    name.textContent = row.name + (String(row.user_id) === myId ? " (you)" : "");
    const pts = document.createElement("span");
    pts.className = "pts";
    pts.textContent = `${row.score} pt${row.score === 1 ? "" : "s"}`;
    li.append(rank, name, pts);
    els.leaderboard.appendChild(li);
  });

  els.end.innerHTML = "";
  if (myId === state.hostId) {
    const again = document.createElement("button");
    again.className = "btn btn-primary";
    again.textContent = "Play again";
    again.onclick = playAgain;
    els.end.appendChild(again);
  } else {
    const wait = document.createElement("p");
    wait.className = "muted small";
    wait.textContent = "The host can start another game.";
    els.end.appendChild(wait);
  }
  const home = document.createElement("a");
  home.className = "btn btn-ghost";
  home.href = "/";
  home.textContent = "Back home";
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
      lastPlayersKey = "";
      if (data.message) setStatus(data.message, "bad");
    }
  } catch (err) {
    pendingPick = null;
    lastPlayersKey = "";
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
    const res = await fetch(`/api/game/state/${roomNumber}?userId=${encodeURIComponent(myId)}`);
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
      lastPlayersKey = "";
      updateScore();
    }

    if (state.phase === "finished") {
      phase = "finished";
      await updateScore();
      return renderLeaderboard(state);
    }

    if (phase === "finished" || els.songCard.hidden) showPlayingView(true);

    if (state.currentIndex !== roundIndex) {
      roundIndex = state.currentIndex;
      pendingPick = null;
      playTrack(state.current.trackId);
      // Replay the entrance animation for the new song
      els.songCard.classList.remove("enter");
      void els.songCard.offsetWidth;
      els.songCard.classList.add("enter");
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
setInterval(poll, 1000);
