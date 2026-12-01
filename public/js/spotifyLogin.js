// Login state lives in localStorage as `userData` = { id, display_name }.
// The server does the Spotify login and hands us the user id/name in the URL hash.

function getUser() {
  try {
    return JSON.parse(localStorage.getItem("userData") || "null");
  } catch {
    return null;
  }
}

async function loadMyTracks(user) {
  const wrap = document.getElementById("my-tracks");
  const list = document.getElementById("top-tracks");
  if (!list || !user) return;
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(user.id)}/tracks`);
    const data = await res.json();
    const tracks = data.tracks || [];
    list.innerHTML = "";
    tracks.forEach((t, i) => {
      const li = document.createElement("li");
      const num = document.createElement("span");
      num.textContent = i + 1;
      const text = document.createElement("span");
      text.textContent = t.name + " ";
      const artist = document.createElement("span");
      artist.className = "artist";
      artist.textContent = "· " + t.artists;
      text.appendChild(artist);
      li.append(num, text);
      list.appendChild(li);
    });
    document.getElementById("track-count").textContent = tracks.length
      ? `${tracks.length} songs`
      : "none yet — listen to some music and log in again";
    wrap.hidden = false;
  } catch (err) {
    console.error("Failed to load tracks", err);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.hash.substring(1));

  if (params.get("error")) {
    alert("Spotify login failed: " + params.get("error"));
  } else if (params.get("user_id")) {
    localStorage.setItem(
      "userData",
      JSON.stringify({
        id: params.get("user_id"),
        display_name: params.get("display_name"),
      }),
    );
  }
  if (window.location.hash) {
    history.replaceState(null, "", window.location.pathname);
  }

  // Clean up keys from the old version of the app
  localStorage.removeItem("accessToken");
  localStorage.removeItem("topTracks");

  const user = getUser();
  document.getElementById("logged-in").hidden = !user;
  document.getElementById("logged-out").hidden = Boolean(user);

  if (user) {
    document.getElementById("user-name").textContent = user.display_name || user.id;
    loadMyTracks(user);
  }

  document.getElementById("login-btn").addEventListener("click", () => {
    window.location.href = "/login";
  });
  document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("userData");
    window.location.reload();
  });
});
