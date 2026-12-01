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
  const list = document.getElementById("top-tracks");
  if (!list || !user) return;
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(user.id)}/tracks`);
    const data = await res.json();
    list.innerHTML = "";
    (data.tracks || []).forEach((t) => {
      const li = document.createElement("li");
      li.textContent = `${t.name} by ${t.artists}`;
      list.appendChild(li);
    });
    if (!data.tracks?.length) {
      list.innerHTML =
        "<li>No top tracks found for the last 4 weeks — listen to some music and log in again!</li>";
    }
  } catch (err) {
    console.error("Failed to load tracks", err);
  }
}

window.addEventListener("load", () => {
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
  const loginButton = document.getElementById("login-btn");
  const logoutButton = document.getElementById("logout-btn");
  const userInfo = document.querySelector(".div-user-info");

  if (user) {
    loginButton.style.display = "none";
    logoutButton.style.display = "block";
    document.getElementById("user-name").textContent =
      user.display_name || user.id;
    if (userInfo) userInfo.style.display = "";
    loadMyTracks(user);
  } else {
    loginButton.style.display = "block";
    logoutButton.style.display = "none";
    if (userInfo) userInfo.style.display = "none";
  }

  loginButton.addEventListener("click", () => {
    window.location.href = "/login";
  });
  logoutButton.addEventListener("click", () => {
    localStorage.removeItem("userData");
    window.location.reload();
  });
});
