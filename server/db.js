import mysql from "mysql2/promise";
import dotenv from "dotenv";
dotenv.config();

// Hosted databases (TiDB Cloud, Aiven, Railway…) need TLS: set DATABASE_SSL=true.
const ssl =
  process.env.DATABASE_SSL === "true"
    ? { minVersion: "TLSv1.2", rejectUnauthorized: true }
    : undefined;

// Either a single DATABASE_URL (mysql://user:pass@host:port/db)
// or the separate DATABASE_* variables.
const db = mysql.createPool({
  ...(process.env.DATABASE_URL
    ? { uri: process.env.DATABASE_URL }
    : {
        host: process.env.DATABASE_HOST,
        user: process.env.DATABASE_USER,
        password: process.env.DATABASE_PASSWORD,
        database: process.env.DATABASE_NAME,
        port: Number(process.env.DATABASE_PORT) || 3306,
      }),
  ssl,
  // Keep this small: on Vercel every function instance gets its own pool.
  connectionLimit: Number(process.env.DATABASE_POOL_SIZE) || 5,
});

// Ensure required tables exist
async function initializeDatabase() {
  const connection = await db.getConnection();
  try {
    await connection.query(
      `CREATE TABLE IF NOT EXISTS users (
        userId VARCHAR(64) PRIMARY KEY,
        accessToken TEXT,
        displayName VARCHAR(255)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    );

    // Migration: add displayName column if missing
    try {
      await connection.query(
        `ALTER TABLE users ADD COLUMN displayName VARCHAR(255)`,
      );
    } catch (err) {
      if (err.code !== "ER_DUP_FIELDNAME") {
        console.warn("Migration warning:", err.message);
      }
    }

    await connection.query(
      `CREATE TABLE IF NOT EXISTS tracks (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId VARCHAR(64) NOT NULL,
        songId VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        artists VARCHAR(255) NOT NULL,
        cover TEXT,
        preview_url TEXT,
        UNIQUE KEY unique_user_song (userId, songId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    );

    // Migration: add cover column if it doesn't exist (older DBs)
    try {
      await connection.query(`ALTER TABLE tracks ADD COLUMN cover TEXT`);
    } catch (err) {
      // Column already exists, ignore error
      if (err.code !== "ER_DUP_FIELDNAME") {
        console.warn("Migration warning:", err.message);
      }
    }

    // Migration: add preview_url column if missing
    try {
      await connection.query(`ALTER TABLE tracks ADD COLUMN preview_url TEXT`);
    } catch (err) {
      if (err.code !== "ER_DUP_FIELDNAME") {
        console.warn("Migration warning:", err.message);
      }
    }

    await connection.query(
      `CREATE TABLE IF NOT EXISTS rooms (
        room_number VARCHAR(16) PRIMARY KEY,
        hosts_id VARCHAR(64) NOT NULL,
        participants TEXT,
        game_started BOOLEAN DEFAULT FALSE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    );

    await connection.query(
      `CREATE TABLE IF NOT EXISTS game_sessions (
        room_number VARCHAR(16) PRIMARY KEY,
        songs JSON NOT NULL,
        current_index INT NOT NULL DEFAULT 0,
        total INT NOT NULL DEFAULT 10,
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    );

    // Migration: rounds are timed by the server
    try {
      await connection.query(
        `ALTER TABLE game_sessions ADD COLUMN round_started_at TIMESTAMP NULL`,
      );
    } catch (err) {
      if (err.code !== "ER_DUP_FIELDNAME") {
        console.warn("Migration warning:", err.message);
      }
    }

    // One guess per player per round (the primary key enforces it)
    await connection.query(
      `CREATE TABLE IF NOT EXISTS game_guesses (
        room_number VARCHAR(16) NOT NULL,
        round_index INT NOT NULL,
        user_id VARCHAR(64) NOT NULL,
        guessed_user_id VARCHAR(64) NOT NULL,
        correct BOOLEAN NOT NULL DEFAULT FALSE,
        PRIMARY KEY (room_number, round_index, user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    );

    await connection.query(
      `CREATE TABLE IF NOT EXISTS game_scores (
        room_number VARCHAR(16) NOT NULL,
        user_id VARCHAR(64) NOT NULL,
        score INT NOT NULL DEFAULT 0,
        PRIMARY KEY (room_number, user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    );
  } finally {
    connection.release();
  }
}

export { db, initializeDatabase };
