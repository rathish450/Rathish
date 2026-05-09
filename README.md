# Resume AI Reviewer

Resume AI Reviewer is a small web application that lets a user upload a PDF resume, extracts readable text, and returns structured feedback: an overall score, profile summary, strengths, weaknesses, missing areas, improvement suggestions, detected keywords, section-wise scores, and optional job-description matching.

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

To enable OpenAI analysis, set:

```bash
OPENAI_API_KEY=your_api_key
OPENAI_MODEL=gpt-4o-mini
```

If no API key is provided, the app still works in local fallback mode using deterministic resume heuristics. That is useful for demos, but the intended AI path is OpenAI-compatible chat completion.

## Architecture / Flow

1. The frontend in `public/` accepts a PDF and optional job description.
2. The Express backend receives the file through `multer` in memory.
3. `pdf-parse` extracts readable PDF text.
4. The server normalizes the text and validates that enough content was extracted.
5. If `OPENAI_API_KEY` exists, the resume text and optional job description are sent to OpenAI with a strict JSON prompt.
6. If no API key exists, a local fallback analyzer scores sections, checks keyword coverage, and returns the same response shape.
7. The frontend renders the structured result in a readable results screen.

## AI Tools / Models Used

- Primary model path: OpenAI Chat Completions API.
- Default model: `gpt-4o-mini`, configurable with `OPENAI_MODEL`.
- Development assistance: I used an AI coding assistant to scaffold the Express route, prompt shape, response normalization, frontend rendering, and README. I manually reviewed the flow for file validation, JSON coercion, fallback behavior, and browser rendering.

## Prompt Used

The backend sends this prompt shape to the AI model:

```text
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
```

The full runtime prompt also appends the optional job description and the extracted resume text.

## What Worked Well

- Keeping the AI response as JSON made the UI predictable.
- Adding response coercion protects the frontend from missing fields or malformed score values.
- The local fallback makes the demo usable even when an API key is not available.
- Optional job-description matching adds value without complicating the required flow.

## Where AI Output Needed Manual Correction

- LLMs can overstate candidate abilities if the prompt does not warn against inventing credentials, so the prompt explicitly says not to invent facts.
- Scores can be inconsistent across runs, so temperature is low and the backend clamps scores to `0-100`.
- JSON output can occasionally miss fields, so the backend normalizes every response into the expected schema.

## Assumptions Made

- PDF support is enough for the assignment.
- Uploaded files are limited to 5 MB and are processed in memory for simplicity.
- Scanned image PDFs are out of scope unless OCR is added later.
- The app can use OpenAI when configured, and a local fallback is acceptable for development and demos without secrets.

## Limitations

- No OCR for scanned PDFs.
- No DOC/DOCX parsing.
- No authentication or persistent upload storage.
- Local fallback is heuristic and less nuanced than a real LLM.
- The app does not currently export the analysis as a PDF.

## Improvements With More Time

- Add OCR for scanned resumes.
- Support DOCX uploads.
- Add downloadable PDF reports.
- Add richer job matching with weighted skills and role seniority.
- Store past analyses in a database.
- Add automated tests for parsing, prompt coercion, and API error paths.
