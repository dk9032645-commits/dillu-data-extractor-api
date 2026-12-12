const express = require("express");
const cors = require("cors");
const multer = require("multer");

const app = express();
app.use(cors());
app.use(express.json({ limit: "6mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 }
});

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = "gemini-2.5-flash";

app.get("/", (req, res) => {
  res.json({ ok: true, service: "Dillu Data Extractor AI API" });
});

app.post("/extract", upload.single("file"), async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(500).json({ error: "GEMINI_API_KEY missing in environment variables" });
    }

    const parts = [];
    const passwordHint = req.body?.password ? " PDF password hint (if needed): " + String(req.body.password) + "." : "";
const promptText =
  "Extract ALL table rows (such as bank statement transactions or fee records) cleanly from this document without skipping rows or repeating page headers as data rows." +
  passwordHint +
  " Return ONLY valid JSON in this exact format: {\"columns\":[\"Date\",\"Details\",\"Debit\",\"Credit\",\"Balance\"],\"rows\":[{\"Date\":\"\",\"Details\":\"\",\"Debit\":\"\",\"Credit\":\"\",\"Balance\":\"\"}]}. " +
  "Use exact column headers from the document when available, and keep exact numbers/amounts as shown.";
parts.push({ text: promptText });

    if (req.file) {
      const mimeType = req.file.mimetype || "application/pdf";
      parts.push({
        inlineData: {
          mimeType,
          data: req.file.buffer.toString("base64")
        }
      });
      req.file.buffer = null;
    } else if (Array.isArray(req.body?.pages) && req.body.pages.length > 0) {
      for (const p of req.body.pages.slice(0, 20)) {
        if (p && p.imageBase64) {
          parts.push({
            inlineData: {
              mimeType: "image/jpeg",
              data: p.imageBase64
            }
          });
        }
      }
    } else {
      return res.status(400).json({ error: "No PDF file or page images provided" });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const apiRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json"
        }
      })
    });

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      return res.status(apiRes.status).json({ error: "Gemini API error", details: errText.slice(0, 300) });
    }

    const data = await apiRes.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.map(x => x.text || "").join("") || "{}";

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      const cleaned = rawText.replace(/```json|```/gi, "").trim();
      parsed = JSON.parse(cleaned);
    }

    const rows = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.rows) ? parsed.rows : []);

    const columns = Array.isArray(parsed?.columns) && parsed.columns.length
      ? parsed.columns
      : (rows[0] ? Object.keys(rows[0]) : ["Data"]);

    return res.json({ columns, rows });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Server running on port " + PORT);
});
