const roomNumber = window.location.pathname.split("/")[2];
const user = JSON.parse(localStorage.getItem("userData") || "null");
const playersContainer = document.getElementById("players-container");
const startBtn = document.getElementById("start-game-btn");
const statusEl = document.getElementById("room-status");

document.getElementById("room-id-display").textContent = "Room ID: " + roomNumber;

if (!user) {
  alert("Log in with Spotify first.");
  window.location.href = "/";
}

function renderPlayers(players, hostId) {
  playersContainer.innerHTML = "";
  players.forEach((p) => {
    const div = document.createElement("div");
    div.className = "player";
    const name = document.createElement("h3");
    name.textContent = (p.id === hostId ? "👑 " : "") + p.name;
    const songs = document.createElement("p");
    songs.textContent = p.trackCount
      ? `${p.trackCount} songs`
      : "no songs yet — log in again";
    div.append(name, songs);
    playersContainer.appendChild(div);
  });
}

let joined = false;
async function refresh() {
  try {
    const res = await fetch(`/api/room/${roomNumber}`);
    if (res.status === 404) {
      playersContainer.innerHTML = '<div class="error">Room not found.</div>';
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
    startBtn.style.display = isHost ? "" : "none";
    statusEl.textContent = isHost
      ? data.players.length < 2
        ? "Waiting for friends to join…"
        : ""
      : "Waiting for the host to start the game…";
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
