const roomNumber = window.location.pathname.split("/")[2];
const user = JSON.parse(localStorage.getItem("userData") || "null");
const playersContainer = document.getElementById("players-container");
const startBtn = document.getElementById("start-game-btn");
const statusEl = document.getElementById("room-status");
const countEl = document.getElementById("player-count");

document.getElementById("room-id-display").textContent = roomNumber;
document.title = `Spotify Roulette · Room ${roomNumber}`;

if (!user) {
  alert("Log in with Spotify first.");
  window.location.href = "/";
}

const copyBtn = document.getElementById("copy-link-btn");
copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    copyBtn.textContent = "Link copied ✓";
  } catch {
    copyBtn.textContent = window.location.href;
  }
  setTimeout(() => (copyBtn.textContent = "Copy invite link"), 2000);
});

let lastRender = "";
function renderPlayers(players, hostId) {
  // Only re-render when something changed, so tiles don't flicker every poll
  const key = JSON.stringify(players);
  if (key === lastRender) return;
  lastRender = key;

  playersContainer.innerHTML = "";
  players.forEach((p) => {
    const tile = playerTile(p, {
      isHost: p.id === hostId,
      isMe: p.id === user?.id,
      meta: p.trackCount ? `${p.trackCount} songs` : "no songs",
    });
    tile.classList.add("enter");
    playersContainer.appendChild(tile);
  });
  countEl.textContent = `· ${players.length}`;
}

let joined = false;
async function refresh() {
  try {
    const res = await fetch(`/api/room/${roomNumber}`);
    if (res.status === 404) {
      statusEl.textContent = "This room doesn't exist.";
      startBtn.hidden = true;
      return;
    }
    const data = await res.json();

    // Opened the room link directly? Join automatically.
    if (!joined && user && !data.players.some((p) => p.id === user.id)) {
      joined = true;
      await fetch("/join-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomNumber, userID: user.id }),
      });
      return refresh();
    }
    joined = true;

    if (data.gameStarted) {
      window.location.href = `/game/${roomNumber}`;
      return;
    }

    renderPlayers(data.players, data.hostId);
    const isHost = user && user.id === data.hostId;
    startBtn.hidden = !isHost;
    statusEl.textContent = isHost
      ? data.players.length < 2
        ? "Waiting for friends to join…"
        : "Start when everyone's in."
      : "Waiting for the host to start…";
  } catch (err) {
    console.error("Error loading room:", err);
  }
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  try {
    const res = await fetch("/start-game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomNumber, userId: user.id }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      alert(data.error || "Failed to start the game.");
      return;
    }
    window.location.href = data.redirectUrl;
  } catch (err) {
    console.error(err);
    alert("Failed to start the game. Please try again.");
  } finally {
    startBtn.disabled = false;
  }
});

refresh();
setInterval(refresh, 2000);
