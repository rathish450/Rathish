# Rathish
const form = document.querySelector("#resumeForm");
const fileInput = document.querySelector("#resumeFile");
const fileTitle = document.querySelector("#fileTitle");
const errorBox = document.querySelector("#errorBox");
const resultsPanel = document.querySelector("#resultsPanel");
const analyzeButton = document.querySelector("#analyzeButton");
const aiStatus = document.querySelector("#aiStatus");
const template = document.querySelector("#resultsTemplate");

checkHealth();

fileInput.addEventListener("change", () => {
  fileTitle.textContent = fileInput.files[0]?.name || "Choose a PDF resume";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorBox.textContent = "";

  const file = fileInput.files[0];
  if (!file) {
    errorBox.textContent = "Please choose a PDF resume first.";
    return;
  }

  if (!file.name.toLowerCase().endsWith(".pdf")) {
    errorBox.textContent = "Only PDF files are supported.";
    return;
  }

  const formData = new FormData(form);
  setLoading(true);

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      body: formData
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to analyze the resume.");
    }

    renderResults(data);
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    setLoading(false);
  }
});

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    aiStatus.textContent = data.aiConfigured ? "OpenAI analysis enabled" : "Local fallback mode";
  } catch {
    aiStatus.textContent = "Server not reachable";
  }
}

function setLoading(isLoading) {
  analyzeButton.disabled = isLoading;
  analyzeButton.textContent = isLoading ? "Analyzing..." : "Analyze Resume";
}

function renderResults(data) {
  const fragment = template.content.cloneNode(true);
  const analysis = data.analysis;

  fragment.querySelector("#resultFileName").textContent = data.fileName;
  fragment.querySelector("#analysisMode").textContent = `Generated with ${analysis.analysisMode}`;
  fragment.querySelector("#overallScore").textContent = analysis.overallScore;
  fragment.querySelector("#profileSummary").textContent = analysis.profileSummary;

  renderList(fragment, "#strengths", analysis.strengths);
  renderList(fragment, "#weaknesses", analysis.weaknesses);
  renderList(fragment, "#missingAreas", analysis.missingAreas);
  renderList(fragment, "#suggestions", analysis.suggestions);
  renderSectionScores(fragment.querySelector("#sectionScores"), analysis.sectionScores);
  renderChips(fragment.querySelector("#keywordsFound"), analysis.keywordsFound);
  renderJobMatch(fragment, analysis.jobMatch);

  resultsPanel.replaceChildren(fragment);
}

function renderList(root, selector, items) {
  const list = root.querySelector(selector);
  list.replaceChildren(...items.map((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    return li;
  }));
}

function renderSectionScores(container, scores) {
  const labels = {
    experience: "Experience",
    skills: "Skills",
    education: "Education",
    projects: "Projects",
    impactMetrics: "Impact"
  };

  const rows = Object.entries(labels).map(([key, label]) => {
    const score = scores[key] ?? 0;
    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `
      <span>${label}</span>
      <span class="bar-track"><span class="bar-fill" style="width: ${score}%"></span></span>
      <strong>${score}</strong>
    `;
    return row;
  });

  container.replaceChildren(...rows);
}

function renderChips(container, items) {
  if (!items.length) {
    const empty = document.createElement("span");
    empty.className = "mode-label";
    empty.textContent = "None detected.";
    container.replaceChildren(empty);
    return;
  }

  container.replaceChildren(...items.map((item) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = item;
    return chip;
  }));
}

function renderJobMatch(root, jobMatch) {
  const score = root.querySelector("#jobMatchScore");
  score.textContent = jobMatch.score === null ? "Paste a job description to calculate a match score." : `Match score: ${jobMatch.score}/100`;
  renderChips(root.querySelector("#matchedKeywords"), jobMatch.matchedKeywords);
  renderChips(root.querySelector("#missingKeywords"), jobMatch.missingKeywords);
}
