#!/usr/bin/env node
/**
 * Post-deploy synthetic headless Chrome smoke test (zero external deps).
 * Uses Node >=22 built-in WebSocket + fetch against Chrome DevTools Protocol.
 *
 * Usage:
 *   node scripts/smoke-check.mjs [baseUrl]
 */
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const BASE_URL = (process.argv[2] || "https://naijahomemade.com").replace(/\/+$/, "");
const CHROME_PATH = process.env.CHROME_BIN || "/usr/bin/google-chrome";
const TIMEOUT_MS = 45_000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function launchChrome(userDataDir) {
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--remote-debugging-port=0",
    "--window-size=390,844",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ];

  const proc = spawn(CHROME_PATH, args, { stdio: ["ignore", "ignore", "pipe"] });

  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for Chrome DevTools WebSocket"));
    }, 12_000);

    let stderrBuf = "";
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });

    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely with code ${code}: ${stderrBuf}`));
    });
  });

  return { proc, browserWsUrl: wsUrl };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();

    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const fn of handlers) fn(msg.params);
      }
    });
  }

  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout on ${method}`));
        }
      }, 15_000);

      this.pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          "Evaluate exception"
      );
    }
    return res?.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

async function runSmokeChecks() {
  const startAll = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nhm-smoke-"));
  let chromeProc = null;
  let client = null;
  let deadlineTimer = null;

  const uncaughtErrors = [];
  const failedAssetsOrApis = [];
  const stepResults = [];

  const recordStep = (name, ok, detail) => {
    stepResults.push({ name, ok, detail });
    const icon = ok ? "PASS" : "FAIL";
    console.log(`[${icon}] ${name}: ${detail}`);
  };

  try {
    deadlineTimer = setTimeout(() => {
      console.error(`Global timeout (${TIMEOUT_MS}ms) exceeded.`);
      process.exit(1);
    }, TIMEOUT_MS);
    deadlineTimer.unref?.();

    const { proc, browserWsUrl } = await launchChrome(tmpDir);
    chromeProc = proc;

    const httpOrigin = browserWsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*$/, "");
    const targetsRes = await fetch(`${httpOrigin}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("Could not find page target in Chrome DevTools");
    }

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.open();

    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });

    const baseHost = new URL(BASE_URL).hostname;

    client.on("Runtime.exceptionThrown", (params) => {
      const ex = params?.exceptionDetails;
      const msg = ex?.exception?.description || ex?.text || "Unknown JS runtime exception";
      uncaughtErrors.push(String(msg).slice(0, 260));
    });

    client.on("Network.responseReceived", (params) => {
      const resp = params?.response;
      if (!resp?.url) return;
      let parsedUrl;
      try {
        parsedUrl = new URL(resp.url);
      } catch {
        return;
      }
      if (parsedUrl.hostname !== baseHost) return;

      if (resp.status >= 500) {
        failedAssetsOrApis.push(`HTTP ${resp.status} on ${parsedUrl.pathname}`);
      } else if (
        (parsedUrl.pathname.startsWith("/assets/") && (parsedUrl.pathname.endsWith(".js") || parsedUrl.pathname.endsWith(".css"))) &&
        resp.status >= 400
      ) {
        failedAssetsOrApis.push(`Asset HTTP ${resp.status} on ${parsedUrl.pathname}`);
      }
    });

    // Flow 1: Home Tab Load
    await client.send("Page.navigate", { url: `${BASE_URL}/?tab=home` });
    await sleep(3200);
    const homeMetrics = await client.evalJs(`(() => ({
      mounted: Boolean(window.__appMounted),
      rootLen: (document.getElementById('root')?.innerText || '').trim().length,
      videoCards: document.querySelectorAll('video, img').length,
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    }))()`);
    recordStep(
      "Landing Home Load (Mobile 390px)",
      Boolean(homeMetrics?.mounted && homeMetrics?.rootLen > 20 && homeMetrics?.overflowPx <= 2),
      `mounted=${homeMetrics?.mounted}, textLen=${homeMetrics?.rootLen}, media=${homeMetrics?.videoCards}, overflow=${homeMetrics?.overflowPx}px`
    );

    // Flow 2: Explore Tab + Stories Tray
    await client.send("Page.navigate", { url: `${BASE_URL}/?tab=explore` });
    await sleep(3200);
    const exploreMetrics = await client.evalJs(`(() => ({
      rootLen: (document.getElementById('root')?.innerText || '').trim().length,
      storyItems: document.querySelectorAll('.nhm-story-tray-item, [class*="story"]').length,
      imgs: document.querySelectorAll('img').length
    }))()`);
    recordStep(
      "Explore Feed & Stories Tray",
      Boolean(exploreMetrics?.rootLen > 20 && exploreMetrics?.imgs > 0),
      `textLen=${exploreMetrics?.rootLen}, storyTiles=${exploreMetrics?.storyItems}, images=${exploreMetrics?.imgs}`
    );

    // Flow 3: Profile / Settings Tab Load
    await client.send("Page.navigate", { url: `${BASE_URL}/?tab=profile` });
    await sleep(2200);
    const profileMetrics = await client.evalJs(`(() => ({
      rootLen: (document.getElementById('root')?.innerText || '').trim().length,
      hasAuthOrProfile: /Sign in|Log in|Create|Settings|Edit profile|Creator/i.test(document.body.innerText || '')
    }))()`);
    recordStep(
      "Profile / Auth Tab",
      Boolean(profileMetrics?.rootLen > 20 && profileMetrics?.hasAuthOrProfile),
      `textLen=${profileMetrics?.rootLen}, renderedUi=${profileMetrics?.hasAuthOrProfile}`
    );

    // Flow 4: API & Diagnostics Contracts
    const [healthRes, storiesRes, diagAuthRes, feedbackValRes] = await Promise.all([
      fetch(`${BASE_URL}/api/health`),
      fetch(`${BASE_URL}/api/stories/active`),
      fetch(`${BASE_URL}/api/admin/behavior/diagnostics`),
      fetch(`${BASE_URL}/api/support/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "playback", message: "" }),
      }),
    ]);

    const healthOk = healthRes.status === 200 && Boolean((await healthRes.json().catch(() => ({})))?.ok);
    const storiesOk = storiesRes.status === 200;
    const authProtected = diagAuthRes.status === 401;
    const feedbackValidated = feedbackValRes.status === 400;

    recordStep(
      "API & Diagnostics Contracts",
      healthOk && storiesOk && authProtected && feedbackValidated,
      `health=${healthRes.status}, stories=${storiesRes.status}, diagUnauth=${diagAuthRes.status}, feedbackVal=${feedbackValRes.status}`
    );

    recordStep(
      "Zero Uncaught JS & 5xx Network Errors",
      uncaughtErrors.length === 0 && failedAssetsOrApis.length === 0,
      `jsExceptions=${uncaughtErrors.length}, failedRequests=${failedAssetsOrApis.length}`
    );

    if (uncaughtErrors.length > 0) {
      console.error("Uncaught JS exceptions:\n - " + uncaughtErrors.join("\n - "));
    }
    if (failedAssetsOrApis.length > 0) {
      console.error("Failed own-origin requests:\n - " + failedAssetsOrApis.join("\n - "));
    }

    const allOk = stepResults.every((s) => s.ok);
    console.log(`\nSmoke check finished in ${Date.now() - startAll}ms — ${allOk ? "ALL PASSED" : "FAILURES DETECTED"}`);
    process.exitCode = allOk ? 0 : 1;
  } finally {
    if (deadlineTimer) clearTimeout(deadlineTimer);
    if (client) client.close();
    if (chromeProc && !chromeProc.killed) {
      try {
        chromeProc.kill("SIGKILL");
      } catch {
        // Ignore
      }
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }
  }
}

runSmokeChecks().catch((err) => {
  console.error("Smoke check crashed:", err);
  process.exit(1);
});
