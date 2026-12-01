import fetch from "node-fetch";

// All Spotify Web API calls live here.
//
// Notes on the current (2026) Spotify Web API rules for apps in Development Mode:
// - `preview_url` on tracks is always null, so audio is played with the Spotify embed player.
// - GET /v1/users/{id} is no longer available, so display names are stored at login time.
// - Only users added in the app's Dashboard → "User Management" can log in.
// - /me/top/tracks returns at most 50 items per request, so we page through it.

const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";

const basicAuth = () =>
  "Basic " +
  Buffer.from(`${process.env.CLIENT_ID}:${process.env.CLIENT_SECRET}`).toString(
    "base64",
  );

async function spotifyError(res, what) {
  const body = await res.text().catch(() => "");
  let hint = "";
  if (res.status === 403) {
    hint =
      " (403: this Spotify account is probably not added under User Management in the Spotify Developer Dashboard)";
  }
  return new Error(`${what} failed: ${res.status} ${body}${hint}`);
}

export async function exchangeCode(code, redirectUri) {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: basicAuth(),
    },
    body: new URLSearchParams({
      code,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw await spotifyError(res, "Token exchange");
  return res.json();
}

export async function getMe(accessToken) {
  const res = await fetch(`${API}/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await spotifyError(res, "Fetching profile");
  return res.json();
}

/**
 * Fetch up to `count` of the user's top tracks.
 * timeRange: short_term (~4 weeks), medium_term (~6 months), long_term (~1 year)
 */
export async function getTopTracks(accessToken, count = 100, timeRange = "short_term") {
  const tracks = [];
  let url = `${API}/me/top/tracks?time_range=${timeRange}&limit=50&offset=0`;

  while (url && tracks.length < count) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw await spotifyError(res, "Fetching top tracks");
    const data = await res.json();
    tracks.push(...(data.items || []));
    url = data.next;
  }

  return tracks.slice(0, count).map((track) => ({
    id: track.id,
    name: track.name,
    artists: track.artists.map((a) => a.name).join(", "),
    cover: track.album?.images?.[0]?.url || null,
  }));
}
