// ChatGPT auto-prompter
// Usage: open your ChatGPT chat, open DevTools (Cmd+Option+J), paste this whole file, press Enter.
// Stop it any time by running:  stopAutoPrompt()

(() => {
  // ---------- CONFIG ----------
  const PROMPTS = [
    "generate another animal I have not seen before",
    // add more lines here to rotate through them
  ];
  const INTERVAL_MIN = 3;      // minutes between prompts
  const MAX_RUNS = 50;         // stop after this many sends (Infinity for no limit)
  const SEND_IMMEDIATELY = true; // send the first prompt right away
  // ----------------------------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log("%c[auto-prompt]", "color:#10a37f;font-weight:bold", ...a);

  const getComposer = () =>
    document.querySelector('#prompt-textarea, .ProseMirror[contenteditable="true"][role="textbox"]');

  const findButton = (labels) => {
    const scope = getComposer()?.closest("fieldset, form") || document;
    return [...scope.querySelectorAll("button")].find((b) =>
      labels.some((l) => (b.getAttribute("aria-label") || "").toLowerCase().startsWith(l)) ||
      labels.some((l) => (b.dataset.testid || "").startsWith(l))
    );
  };

  // Busy if the Stop button shows OR any turn on the page isn't marked complete yet.
  const isGenerating = () =>
    !!findButton(["stop"]) ||
    [...document.querySelectorAll("[data-talvt-turn-state]")].some(
      (e) => e.getAttribute("data-talvt-turn-state") !== "complete"
    );

  // The page only renders the newest few turns, so we track the id of the latest
  // user message instead of counting messages.
  const lastUserMsgId = () => {
    const bubbles = document.querySelectorAll('[data-user-message-bubble], [data-message-author-role="user"]');
    const last = bubbles[bubbles.length - 1];
    return last?.closest("[data-turn-key]")?.getAttribute("data-turn-key") ||
           last?.getAttribute("data-message-id") || last?.innerText || null;
  };

  // The Stop button can briefly disappear mid-generation (e.g. between the text reply and
  // the image step), so only treat the chat as idle after several clear checks in a row.
  async function waitUntilIdle(maxWaitMs = 15 * 60 * 1000, stableChecks = 5) {
    const start = Date.now();
    let clear = 0;
    while (clear < stableChecks) {
      if (Date.now() - start > maxWaitMs) return false;
      clear = isGenerating() ? 0 : clear + 1;
      await sleep(1000);
    }
    return true;
  }

  // Returns true only if a new user message actually appears in the chat.
  async function sendPrompt(text) {
    const box = getComposer();
    if (!box) throw new Error("Composer text box not found");
    const before = lastUserMsgId();

    box.focus();
    // Clear anything already typed, then insert text the way a user would
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, text);

    let clicked = false;
    for (let i = 0; i < 20 && !clicked; i++) {
      const btn = findButton(["send"]);
      if (btn && !btn.disabled) { btn.click(); clicked = true; }
      else await sleep(250);
    }
    if (!clicked) {
      document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
      return false;
    }
    for (let i = 0; i < 30; i++) {
      const now = lastUserMsgId();
      if (now && now !== before) return true;
      await sleep(500);
    }
    return false;
  }

  let runs = 0;
  let timer = null;
  let busy = false;

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      if (runs >= MAX_RUNS) return stop();
      const prompt = PROMPTS[runs % PROMPTS.length];
      if (isGenerating()) log("Still generating — waiting for it to finish…");
      if (!(await waitUntilIdle())) { log("Timed out waiting; skipping this round."); return; }
      if (await sendPrompt(prompt)) {
        runs++;
        log(`Sent #${runs}: "${prompt}" — next in ${INTERVAL_MIN} min (${new Date(Date.now() + INTERVAL_MIN * 60000).toLocaleTimeString()})`);
        if (runs >= MAX_RUNS) stop();
      } else {
        log("Send didn't go through; will try again next interval.");
      }
    } catch (e) {
      log("Error:", e.message);
    } finally {
      busy = false;
    }
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    log(`Stopped after ${runs} prompt(s).`);
  }

  if (window.stopAutoPrompt) window.stopAutoPrompt(); // replace any previous run
  window.stopAutoPrompt = stop;

  timer = setInterval(tick, INTERVAL_MIN * 60 * 1000);
  log(`Started: every ${INTERVAL_MIN} min, max ${MAX_RUNS} runs. Run stopAutoPrompt() to stop.`);
  if (SEND_IMMEDIATELY) tick();
})();
