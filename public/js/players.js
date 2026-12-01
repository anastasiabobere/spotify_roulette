// Shared helper: builds a player tile (used in the lobby and the game).
// opts: { meta, isHost, isMe, clickable, badge }
function playerTile(player, opts = {}) {
  const el = document.createElement(opts.clickable ? "button" : "div");
  el.className = "player";
  if (opts.clickable) el.type = "button";
  el.dataset.userId = player.id;

  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.textContent = (player.name || "?").trim().charAt(0).toUpperCase();

  const info = document.createElement("span");
  info.className = "info";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = player.name;
  info.appendChild(name);

  const metaText = [opts.isHost ? "👑 Host" : null, opts.isMe ? "You" : null, opts.meta]
    .filter(Boolean)
    .join(" · ");
  if (metaText) {
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = metaText;
    info.appendChild(meta);
  }

  el.append(avatar, info);

  if (opts.badge) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = opts.badge;
    el.appendChild(badge);
  }
  return el;
}
