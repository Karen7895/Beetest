const express = require("express");
const cookieParser = require("cookie-parser");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const LANG_COOKIE = "beelingo_lang";
const DEFAULT_LANG = "en";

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

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(cookieParser());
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

app.get("/", (req, res) => {
  const lang = detectLanguage(req);
  res.render("index", {
    lang,
    t: translations[lang],
    supportedLangs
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

app.listen(PORT, () => {
  console.log(`BeeLingo server listening on http://localhost:${PORT}`);
});
