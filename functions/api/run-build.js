// Cloudflare Pages Function: nút "Run" -> gọi GitHub API chạy workflow
// GET  /api/run-build -> trạng thái lượt chạy gần nhất
// POST /api/run-build -> kích hoạt workflow (body: { key: "..." } nếu có RUN_KEY)

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status: status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function ghSetup(env) {
  const repo = env.GH_REPO;
  const token = env.GH_PAT;
  const wf = env.GH_WORKFLOW || "deploy.yml";
  if (!repo || !token) return null;
  return {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "cloudflare-run-button",
    },
    api: "https://api.github.com/repos/" + repo + "/actions/workflows/" + wf,
  };
}

async function latestRun(gh) {
  const r = await fetch(gh.api + "/runs?per_page=1", { headers: gh.headers });
  if (!r.ok) return null;
  const d = await r.json();
  return d.workflow_runs && d.workflow_runs[0] ? d.workflow_runs[0] : null;
}

// GET: trạng thái
export async function onRequestGet({ env }) {
  const gh = ghSetup(env);
  if (!gh) return json(500, { error: "Thiếu biến môi trường GH_REPO / GH_PAT trên Cloudflare" });
  try {
    const run = await latestRun(gh);
    return json(200, run
      ? { status: run.status, conclusion: run.conclusion, started: run.run_started_at, event: run.event }
      : {});
  } catch (e) {
    return json(500, { error: String(e && e.message ? e.message : e) });
  }
}

// POST: kích hoạt
export async function onRequestPost({ request, env }) {
  const gh = ghSetup(env);
  if (!gh) return json(500, { error: "Thiếu biến môi trường GH_REPO / GH_PAT trên Cloudflare" });
  try {
    if (env.RUN_KEY) {
      let body = {};
      try { body = await request.json(); } catch (e) {}
      if (body.key !== env.RUN_KEY) return json(401, { error: "Sai mã chạy" });
    }

    const last = await latestRun(gh);
    if (last && last.status !== "completed") return json(200, { ok: true, running: true });

    const r = await fetch(gh.api + "/dispatches", {
      method: "POST",
      headers: gh.headers,
      body: JSON.stringify({ ref: "main" }),
    });
    if (r.status !== 204) {
      const txt = await r.text();
      return json(500, { error: "GitHub trả lỗi " + r.status + ": " + txt });
    }
    return json(200, { ok: true });
  } catch (e) {
    return json(500, { error: String(e && e.message ? e.message : e) });
  }
}