import "dotenv/config";
import express from "express";
import multer from "multer";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 3000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf")) {
      cb(null, true);
      return;
    }
    cb(new Error("Only PDF resumes are supported right now."));
  }
});

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.OPENAI_API_KEY) });
});

app.post("/api/analyze", upload.single("resume"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Please upload a PDF resume." });
    }

    const resumeText = await extractPdfText(req.file.buffer);
    if (resumeText.length < 250) {
      return res.status(422).json({
        error: "The PDF did not contain enough readable text. Try a text-based PDF rather than a scanned image."
      });
    }

    const jobDescription = String(req.body.jobDescription || "").trim();
    const analysis = await analyzeResume(resumeText, jobDescription);

    res.json({
      fileName: req.file.originalname,
      textPreview: resumeText.slice(0, 1000),
      analysis
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || "Something went wrong while analyzing the resume." });
  }
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: error.message });
  }
  res.status(400).json({ error: error.message || "Invalid upload." });
});

app.listen(port, () => {
  console.log(`Resume AI Reviewer running at http://localhost:${port}`);
});

async function extractPdfText(buffer) {
  const parsed = await pdfParse(buffer);
  return normalizeText(parsed.text);
}

function normalizeText(text) {
  return text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function analyzeResume(resumeText, jobDescription) {
  if (process.env.OPENAI_API_KEY) {
    return analyzeWithOpenAI(resumeText, jobDescription);
  }

  return localStructuredAnalysis(resumeText, jobDescription);
}

async function analyzeWithOpenAI(resumeText, jobDescription) {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const prompt = buildPrompt(resumeText, jobDescription);

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "You are an expert resume reviewer. Return only valid JSON matching the requested schema."
        },
        { role: "user", content: prompt }
      ]
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`AI request failed: ${response.status} ${body}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("AI response was empty.");
  }

  return coerceAnalysis(JSON.parse(content));
}

function buildPrompt(resumeText, jobDescription) {
  return `
Analyze this resume and return a JSON object with exactly these keys:
{
  "overallScore": number from 0 to 100,
  "profileSummary": "2-3 sentence candidate summary",
  "strengths": ["specific strengths"],
  "weaknesses": ["specific weaknesses"],
  "missingAreas": ["missing skills, sections, metrics, or evidence"],
  "suggestions": ["actionable resume improvement suggestions"],
  "keywordsFound": ["important keywords found in the resume"],
  "sectionScores": {
    "experience": number,
    "skills": number,
    "education": number,
    "projects": number,
    "impactMetrics": number
  },
  "jobMatch": {
    "score": number or null,
    "matchedKeywords": ["keywords matching the job description"],
    "missingKeywords": ["important job description keywords missing from the resume"]
  }
}

Scoring should reward quantified impact, relevant skills, clear structure, recent experience, projects, and role alignment.
Be direct but constructive. Do not invent credentials that are not present.

Job description, if provided:
${jobDescription || "No job description provided."}

Resume text:
${resumeText.slice(0, 18000)}
`;
}

function coerceAnalysis(value) {
  const sectionScores = value.sectionScores || {};
  const jobMatch = value.jobMatch || {};
  return {
    overallScore: clampScore(value.overallScore),
    profileSummary: String(value.profileSummary || "The resume has readable content but needs a clearer candidate narrative."),
    strengths: list(value.strengths),
    weaknesses: list(value.weaknesses),
    missingAreas: list(value.missingAreas),
    suggestions: list(value.suggestions),
    keywordsFound: list(value.keywordsFound),
    sectionScores: {
      experience: clampScore(sectionScores.experience),
      skills: clampScore(sectionScores.skills),
      education: clampScore(sectionScores.education),
      projects: clampScore(sectionScores.projects),
      impactMetrics: clampScore(sectionScores.impactMetrics)
    },
    jobMatch: {
      score: jobMatch.score === null || jobMatch.score === undefined ? null : clampScore(jobMatch.score),
      matchedKeywords: list(jobMatch.matchedKeywords),
      missingKeywords: list(jobMatch.missingKeywords)
    },
    analysisMode: process.env.OPENAI_API_KEY ? "OpenAI" : "Local fallback"
  };
}

function localStructuredAnalysis(resumeText, jobDescription) {
  const lower = resumeText.toLowerCase();
  const sections = {
    experience: hasAny(lower, ["experience", "employment", "work history"]),
    skills: hasAny(lower, ["skills", "technical skills", "technologies"]),
    education: hasAny(lower, ["education", "degree", "university", "college"]),
    projects: hasAny(lower, ["projects", "portfolio"]),
    impactMetrics: /\b\d+%|\$\d+|\b\d+x\b|\b\d+\+/.test(lower)
  };

  const keywordBank = [
    "javascript", "typescript", "react", "node", "python", "java", "sql", "aws", "azure",
    "docker", "kubernetes", "machine learning", "data analysis", "leadership", "agile",
    "rest api", "graphql", "ci/cd", "testing", "security", "performance"
  ];
  const keywordsFound = keywordBank.filter((keyword) => includesKeyword(lower, keyword));
  const jdKeywords = extractKeywords(jobDescription);
  const matchedKeywords = jdKeywords.filter((keyword) => includesKeyword(lower, keyword));
  const missingKeywords = jdKeywords.filter((keyword) => !includesKeyword(lower, keyword)).slice(0, 10);

  let score = 45;
  score += sections.experience ? 13 : 0;
  score += sections.skills ? 11 : 0;
  score += sections.education ? 8 : 0;
  score += sections.projects ? 8 : 0;
  score += sections.impactMetrics ? 10 : 0;
  score += Math.min(keywordsFound.length * 2, 12);
  score = Math.min(clampScore(score), 92);

  const strengths = [];
  if (sections.experience) strengths.push("Includes a dedicated experience section.");
  if (sections.skills) strengths.push("Lists technical or professional skills clearly.");
  if (sections.impactMetrics) strengths.push("Uses some measurable results or numeric evidence.");
  if (keywordsFound.length) strengths.push(`Contains relevant keywords such as ${keywordsFound.slice(0, 5).join(", ")}.`);

  const weaknesses = [];
  if (!sections.impactMetrics) weaknesses.push("Impact is not quantified enough with metrics, scale, revenue, time saved, or quality gains.");
  if (!sections.projects) weaknesses.push("Projects or portfolio evidence are missing or not easy to identify.");
  if (resumeText.length < 1800) weaknesses.push("Resume content appears thin; it may need more achievement detail.");
  if (keywordsFound.length < 4) weaknesses.push("Keyword coverage appears limited for automated screening.");

  const missingAreas = [];
  if (!sections.education) missingAreas.push("Education or credentials section.");
  if (!sections.skills) missingAreas.push("Skills section with tools, languages, frameworks, and domain skills.");
  if (!sections.impactMetrics) missingAreas.push("Quantified accomplishments.");
  if (missingKeywords.length) missingAreas.push(`Job description keywords: ${missingKeywords.slice(0, 6).join(", ")}.`);

  return coerceAnalysis({
    overallScore: score,
    profileSummary: summarizeLocally(resumeText, keywordsFound),
    strengths: strengths.length ? strengths : ["The resume has extractable text and a usable base structure."],
    weaknesses: weaknesses.length ? weaknesses : ["The resume would benefit from sharper achievement framing."],
    missingAreas: missingAreas.length ? missingAreas : ["No major mandatory sections were obviously missing."],
    suggestions: [
      "Rewrite bullets to start with strong action verbs and end with measurable business or technical impact.",
      "Add metrics wherever possible: percentages, team size, latency, revenue, cost, users, volume, or time saved.",
      "Keep the skills section aligned with target roles and remove low-signal generic terms.",
      "Make the top summary specific to role, seniority, domain, and strongest tools.",
      "Mirror important job description keywords naturally when they truthfully match your background."
    ],
    keywordsFound,
    sectionScores: {
      experience: sections.experience ? 78 : 35,
      skills: sections.skills ? 76 : 30,
      education: sections.education ? 72 : 35,
      projects: sections.projects ? 72 : 30,
      impactMetrics: sections.impactMetrics ? 74 : 25
    },
    jobMatch: {
      score: jdKeywords.length ? Math.round((matchedKeywords.length / jdKeywords.length) * 100) : null,
      matchedKeywords,
      missingKeywords
    }
  });
}

function summarizeLocally(text, keywordsFound) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);
  const opening = lines.find((line) => line.length > 30 && line.length < 180) || lines[0] || "Candidate profile extracted from the uploaded resume.";
  const keywordText = keywordsFound.length ? ` Key visible skills include ${keywordsFound.slice(0, 6).join(", ")}.` : "";
  return `${opening}${keywordText}`.slice(0, 420);
}

function extractKeywords(text) {
  if (!text) return [];
  const stopWords = new Set([
    "and", "the", "with", "for", "from", "that", "this", "you", "your", "will", "are",
    "our", "have", "has", "job", "role", "work", "team", "using", "into", "about", "need"
  ]);
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9+#/. -]/g, " ")
        .split(/\s+/)
        .map((word) => word.replace(/^[^a-z0-9+#]+|[^a-z0-9+#]+$/g, ""))
        .filter((word) => word.length > 2 && !stopWords.has(word))
    )
  ).slice(0, 35);
}

function hasAny(text, values) {
  return values.some((value) => text.includes(value));
}

function includesKeyword(text, keyword) {
  const escaped = keyword.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9+#])${escaped}([^a-z0-9+#]|$)`, "i").test(text);
}

function list(value) {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean).slice(0, 12);
  if (!value) return [];
  return [String(value)];
}

function clampScore(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, Math.round(numeric)));
}
