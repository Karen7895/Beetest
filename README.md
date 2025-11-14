# BeeLingo

BeeLingo is a localized language-learning landing page with full authentication support. It offers email/password registration, Google OAuth sign-in, and responsive pages inspired by Duolingo's playful aesthetic.

## Prerequisites

- Node.js 18+
- npm 9+
- MySQL 8+
- Google Cloud project with OAuth 2.0 credentials

## Installation

```bash
npm install
```

> **Note:** The project depends on packages that require native builds (`bcrypt`). Ensure build tools are available on your machine.

## Environment configuration

Create a `.env` file in the project root using the keys below:

```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
SESSION_SECRET=
DB_HOST=
DB_USER=
DB_PASSWORD=
DB_NAME=
```

- `SESSION_SECRET` – any long, random string.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` – values from the Google Cloud console OAuth credentials (web application type) with the following authorized redirect URI: `http://localhost:3000/auth/google/callback`.
- `DB_*` – connection details for your MySQL instance.

## Database setup

1. Create a MySQL database that matches the value of `DB_NAME`.
2. Execute the SQL below to provision the `users` table (the server also creates it automatically on start if it does not exist):

```sql
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NULL,
  google_id VARCHAR(255) NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

## Running the project

```bash
npm start
```

The application will be available at `http://localhost:3000`.

## Features

- 🌍 **Localization** – English and Russian UI text served via JSON locale files, including the landing block and authentication pages.
- 🔐 **Authentication** – Email/password sign-up & login with bcrypt hashing, Google OAuth 2.0 sign-in, session management, and MySQL persistence.
- 💻 **Responsive design** – Duolingo-inspired landing block with CTA buttons and fully responsive signup/login forms across desktop, tablet, and mobile breakpoints.

## Project structure

```
public/
  css/
  img/
views/
  partials/
locales/
server.js
```

- `views/partials/navbar.ejs` contains the shared navigation bar and language selector logic.
- `locales/en.json` & `locales/ru.json` store translation strings.
- `server.js` bootstraps Express, localization middleware, authentication, and routes.
