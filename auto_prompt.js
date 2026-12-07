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
  const MAX_RUNS = 200;         // stop after this many sends (Infinity for no limit)
  // ----------------------------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log("%c[auto-prompt]", "color:#10a37f;font-weight:bold", ...a);

  // ChatGPT's composer markup changes often (and sometimes keeps a hidden fallback
  // <textarea> alongside the real editor), so try several selectors and pick the
  // first one that is actually visible and editable.
  const COMPOSER_SELECTORS = [
    '#prompt-textarea[contenteditable="true"]',
    '.ProseMirror[contenteditable="true"]',
    'div[contenteditable="true"][role="textbox"]',
    'textarea#prompt-textarea',
    'textarea[name="prompt-textarea"]',
    'form div[contenteditable="true"]',
    'form textarea',
  ];
  const isVisible = (el) => {
    if (!el || el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
  };
  const getComposer = () => {
    for (const sel of COMPOSER_SELECTORS) {
      const el = [...document.querySelectorAll(sel)].find(isVisible);
      if (el) return el;
    }
    return null;
  };
  async function waitForComposer(timeoutMs = 30000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = getComposer();
      if (el) return el;
      await sleep(500);
    }
    return null;
  }

  // Put text into the composer, working for both contenteditable editors and <textarea>.
  function setComposerText(box, text) {
    box.focus();
    if (box.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    // Select everything inside the editor, then insert text the way a user would
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(box);
    sel.removeAllRanges();
    sel.addRange(range);
    if (!document.execCommand("insertText", false, text)) {
      box.textContent = text;
      box.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
    }
  }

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
    const box = await waitForComposer();
    if (!box) throw new Error("Composer text box not found");
    const before = lastUserMsgId();

    setComposerText(box, text);

    let clicked = false;
    for (let i = 0; i < 20 && !clicked; i++) {
      const btn = findButton(["send", "composer-submit", "submit"]);
      if (btn && !btn.disabled) { btn.click(); clicked = true; }
      else await sleep(250);
    }
    if (!clicked) {
      setComposerText(box, "");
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
  let running = true;
  let wake = null; // resolves the current interval wait early when stopped

  const interruptibleSleep = (ms) =>
    new Promise((r) => {
      const t = setTimeout(r, ms);
      wake = () => { clearTimeout(t); r(); };
    });

  async function tick() {
    const prompt = PROMPTS[runs % PROMPTS.length];
    if (isGenerating()) log("Still generating — waiting for it to finish…");
    if (!(await waitUntilIdle())) { log("Timed out waiting; skipping this round."); return; }
    if (!running) return;
    if (await sendPrompt(prompt)) {
      runs++;
      log(`Sent #${runs}: "${prompt}"`);
    } else {
      log("Send didn't go through; will try again after the interval.");
    }
  }

  // Send first, then wait INTERVAL_MIN, then repeat.
  async function loop() {
    while (running && runs < MAX_RUNS) {
      try {
        await tick();
      } catch (e) {
        log("Error:", e.message);
      }
      if (!running || runs >= MAX_RUNS) break;
      log(`Next prompt in ${INTERVAL_MIN} min (${new Date(Date.now() + INTERVAL_MIN * 60000).toLocaleTimeString()})`);
      await interruptibleSleep(INTERVAL_MIN * 60 * 1000);
    }
    if (running) stop();
  }

  function stop() {
    if (!running) return;
    running = false;
    if (wake) wake();
    log(`Stopped after ${runs} prompt(s).`);
  }

  if (window.stopAutoPrompt) window.stopAutoPrompt(); // replace any previous run
  window.stopAutoPrompt = stop;

  log(`Started: send now, then every ${INTERVAL_MIN} min, max ${MAX_RUNS} runs. Run stopAutoPrompt() to stop.`);
  loop();
})();
