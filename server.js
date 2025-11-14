const express = require("express");
const cookieParser = require("cookie-parser");
const path = require("path");
const fs = require("fs");
const session = require("express-session");
const passport = require("passport");
const LocalStrategy = require("passport-local").Strategy;
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;
const LANG_COOKIE = "beelingo_lang";
const DEFAULT_LANG = "en";

const requiredEnv = [
  "DB_HOST",
  "DB_USER",
  "DB_PASSWORD",
  "DB_NAME",
  "SESSION_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET"
];

const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missingEnv.join(", ")}`
  );
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10
});

const localesDir = path.join(__dirname, "locales");
const supportedLangs = [
  { code: "en", flag: "🇬🇧" },
  { code: "ru", flag: "🇷🇺" }
];

const translations = supportedLangs.reduce((acc, { code }) => {
  const filePath = path.join(localesDir, `${code}.json`);
  acc[code] = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return acc;
}, {});

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

async function initializeDatabase() {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NULL,
      google_id VARCHAR(255) NULL UNIQUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
}

async function getUserByEmail(email) {
  if (!email) return null;
  const [rows] = await pool.execute(
    "SELECT * FROM users WHERE email = ? LIMIT 1",
    [normalizeEmail(email)]
  );
  return rows[0] || null;
}

async function getUserById(id) {
  const [rows] = await pool.execute("SELECT * FROM users WHERE id = ? LIMIT 1", [
    id
  ]);
  return rows[0] || null;
}

async function getUserByGoogleId(googleId) {
  if (!googleId) return null;
  const [rows] = await pool.execute(
    "SELECT * FROM users WHERE google_id = ? LIMIT 1",
    [googleId]
  );
  return rows[0] || null;
}

async function createUser({ email, passwordHash, googleId }) {
  const [result] = await pool.execute(
    "INSERT INTO users (email, password_hash, google_id) VALUES (?, ?, ?)",
    [normalizeEmail(email), passwordHash || null, googleId || null]
  );
  return getUserById(result.insertId);
}

async function attachGoogleId(userId, googleId) {
  await pool.execute("UPDATE users SET google_id = ? WHERE id = ?", [
    googleId,
    userId
  ]);
  return getUserById(userId);
}

passport.use(
  new LocalStrategy(
    { usernameField: "email", passwordField: "password" },
    async (email, password, done) => {
      try {
        const user = await getUserByEmail(email);
        if (!user || !user.password_hash) {
          return done(null, false, { message: "invalidCredentials" });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
          return done(null, false, { message: "invalidCredentials" });
        }

        return done(null, user);
      } catch (error) {
        return done(error);
      }
    }
  )
);

passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: "/auth/google/callback"
    },
    async (_accessToken, _refreshToken, profile, done) => {
      try {
        const googleId = profile.id;
        const email = normalizeEmail(profile.emails?.[0]?.value || "");

        let user = await getUserByGoogleId(googleId);
        if (!user && email) {
          user = await getUserByEmail(email);
          if (user && !user.google_id) {
            user = await attachGoogleId(user.id, googleId);
          }
        }

        if (!user) {
          if (!email) {
            return done(new Error("Google account does not provide an email"));
          }
          user = await createUser({ email, googleId, passwordHash: null });
        }

        return done(null, user);
      } catch (error) {
        return done(error);
      }
    }
  )
);

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const user = await getUserById(id);
    done(null, user);
  } catch (error) {
    done(error);
  }
});

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(cookieParser());
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 1000 * 60 * 60 * 24 * 30
    }
  })
);
app.use(passport.initialize());
app.use(passport.session());
app.use(express.static(path.join(__dirname, "public")));

function detectLanguage(req) {
  const cookieLang = req.cookies[LANG_COOKIE];
  if (cookieLang && translations[cookieLang]) {
    return cookieLang;
  }

  const header = req.headers["accept-language"] || "";
  const candidates = header
    .split(",")
    .map((entry) => entry.split(";")[0].trim().toLowerCase())
    .filter(Boolean);

  for (const candidate of candidates) {
    const shortCode = candidate.slice(0, 2);
    if (translations[shortCode]) {
      return shortCode;
    }
  }

  return DEFAULT_LANG;
}

app.use((req, res, next) => {
  const lang = detectLanguage(req);
  req.lang = lang;
  req.t = translations[lang];
  res.locals.lang = lang;
  res.locals.t = req.t;
  res.locals.supportedLangs = supportedLangs;
  res.locals.currentUser = req.user || null;
  next();
});

app.get("/", (req, res) => {
  res.render("index");
});

app.get("/signup", (req, res) => {
  res.render("signup", { errors: [], formData: { email: "" } });
});

app.post("/signup", async (req, res, next) => {
  const { email, password } = req.body;
  const normalizedEmail = normalizeEmail(email);
  const errors = [];

  if (!normalizedEmail) {
    errors.push(req.t.auth.signup.errors.emailRequired);
  }

  if (!password) {
    errors.push(req.t.auth.signup.errors.passwordRequired);
  } else if (password.length < 8) {
    errors.push(req.t.auth.signup.errors.passwordLength);
  }

  try {
    if (!errors.length) {
      const existing = await getUserByEmail(normalizedEmail);
      if (existing) {
        errors.push(req.t.auth.signup.errors.emailTaken);
      }
    }

    if (errors.length) {
      return res.status(400).render("signup", {
        errors,
        formData: { email: email || "" }
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await createUser({
      email: normalizedEmail,
      passwordHash,
      googleId: null
    });

    req.login(user, (loginError) => {
      if (loginError) {
        return next(loginError);
      }
      return res.redirect("/");
    });
  } catch (error) {
    next(error);
  }
});

app.get("/login", (req, res) => {
  res.render("login", { errors: [], formData: { email: "" } });
});

app.post("/login", (req, res, next) => {
  passport.authenticate("local", (err, user, info) => {
    if (err) {
      return next(err);
    }

    if (!user) {
      const messageKey = info?.message || "generic";
      const errorMessage =
        req.t.auth.login.errors[messageKey] || req.t.auth.login.errors.generic;

      return res.status(401).render("login", {
        errors: [errorMessage],
        formData: { email: req.body.email || "" }
      });
    }

    req.login(user, (loginError) => {
      if (loginError) {
        return next(loginError);
      }
      return res.redirect("/");
    });
  })(req, res, next);
});

app.get(
  "/auth/google",
  passport.authenticate("google", { scope: ["profile", "email"] })
);

app.get(
  "/auth/google/callback",
  passport.authenticate("google", {
    failureRedirect: "/login"
  }),
  (_req, res) => {
    res.redirect("/");
  }
);

app.get("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) {
      return next(err);
    }
    res.redirect("/");
  });
});

app.get("/lang/:code", (req, res) => {
  const code = req.params.code.toLowerCase();
  if (translations[code]) {
    res.cookie(LANG_COOKIE, code, {
      maxAge: 1000 * 60 * 60 * 24 * 365,
      httpOnly: false
    });
  }
  res.redirect(req.get("Referer") || "/");
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).send("Internal Server Error");
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`BeeLingo server listening on http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize database", error);
    process.exit(1);
  });
