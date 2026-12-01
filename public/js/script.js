// Home page: create / join a room.
const currentUser = () => JSON.parse(localStorage.getItem("userData") || "null");

document.getElementById("createRoom").addEventListener("click", async (e) => {
  const user = currentUser();
  if (!user) return alert("Log in with Spotify first");
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const res = await fetch("/create-room", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostID: user.id }),
    });
    const data = await res.json();
    if (data.success) window.location.href = data.roomUrl;
    else alert(data.message || "Failed to create room. Please try again.");
  } catch (err) {
    console.error(err);
    alert("Error connecting to server. Please try again.");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("join-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = currentUser();
  const roomNumber = document.getElementById("joinRoomInput").value.trim();
  if (!user) return alert("Log in with Spotify first");
  if (!roomNumber) return document.getElementById("joinRoomInput").focus();

  try {
    const res = await fetch("/join-room", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomNumber, userID: user.id }),
    });
    const data = await res.json();
    if (data.success) window.location.href = data.roomUrl;
    else alert(data.message);
  } catch (err) {
    console.error("Error joining room:", err);
  }
});
