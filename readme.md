# Spotify Roulette

A party game similar to [Photo Roulette](https://photoroulette.app/), but with your top songs instead of photos.

Everyone logs in with Spotify, one person creates a room and the others join with the code. Each round plays a song from someone's top 100 tracks of the last ~4 weeks, and everyone guesses whose it is. If a song is in several people's lists, any of them counts.

## Run locally

1. `npm install`
2. Copy `.env.example` to `.env` and fill in the Spotify and MySQL values.
3. In the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) → your app → Settings, add the redirect URI `http://127.0.0.1:5500/callback`.
4. `npm start` and open http://127.0.0.1:5500 (use `127.0.0.1`, not `localhost`).

Tables are created automatically on startup.

## Deploy to Vercel

Vercel runs the Express app as a serverless function (`api/index.js`) and serves `public/` as static files. It has no MySQL of its own, so you need a hosted one. [TiDB Cloud Serverless](https://tidbcloud.com) has a free tier and is MySQL-compatible.

1. **Database:** create a TiDB Cloud Serverless cluster and click *Connect*. Copy the connection details (host, port `4000`, user, password) and create a database, for example `spotify_roulette`.
2. **Vercel:** import this GitHub repo at [vercel.com/new](https://vercel.com/new), then add these environment variables:
   - `CLIENT_ID`, `CLIENT_SECRET`
   - `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME`
   - `DATABASE_SSL=true`
   - `REDIRECT_URI=https://<your-project>.vercel.app/callback`
3. **Spotify dashboard:** add `https://<your-project>.vercel.app/callback` as a redirect URI.
4. **Spotify users:** while the Spotify app is in Development Mode, only accounts added under *User Management* can log in (max 5). Add each friend's Spotify email there.
5. Redeploy if you changed environment variables after the first deploy.

## Credits

Spotify API - https://developer.spotify.com/ <br />
Background - https://wweb.dev/resources/animated-css-background-generator
