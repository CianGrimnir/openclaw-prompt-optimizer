import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { installNewSessionOptimizer } from "../dist/new-session.js";

class StubMutationObserver {
  observe() {}
  disconnect() {}
}

function setupDom() {
  const { document, window, HTMLTextAreaElement, Event } = parseHTML(
    `<!doctype html><html><body>
      <section class="agent-chat__composer-shell new-session-page__composer">
        <div class="agent-chat__input agent-chat__input--mobile-toolbar">
          <div class="agent-chat__composer-input-row"><textarea class="new-session-page__message"></textarea></div>
          <div class="agent-chat__composer-footer">
            <div class="agent-chat__composer-lead">
              <div class="agent-chat__attach-menu agent-chat__capability-menu"><button class="agent-chat__input-btn agent-chat__input-btn--attach"></button></div>
            </div>
          </div>
        </div>
      </section>
    </body></html>`,
  );
  globalThis.document = document;
  globalThis.window = window;
  globalThis.HTMLTextAreaElement = HTMLTextAreaElement;
  globalThis.Event = Event;
  globalThis.MutationObserver = StubMutationObserver;
  const root = document.querySelector(".new-session-page__composer");
  return { document, root, textarea: root.querySelector("textarea"), Event };
}

test("new-session composer gains an optimize button and proposal flow", async () => {
  const { root, textarea, Event } = setupDom();
  const calls = [];
  let cancelled = [];
  let resolveInvoke;
  const optimizer = installNewSessionOptimizer({
    invokeOptimize: (input) => {
      calls.push(input);
      return new Promise((resolve) => {
        resolveInvoke = resolve;
      });
    },
    cancelRequest: (id) => cancelled.push(id),
    isEnabled: () => true,
  });
  optimizer.refresh();

  const button = root.querySelector('[data-po-new-session="optimize"]');
  const again = root.querySelector('[data-po-new-session="again"]');
  assert.ok(button, "optimize button mounted");
  assert.ok(again, "try-another button mounted");
  assert.equal(button.previousElementSibling?.className.includes("agent-chat__attach-menu"), true);
  assert.equal(button.disabled, true, "disabled on empty draft");
  assert.equal(again.style.display, "none");

  textarea.value = "fix the bug in auth";
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(button.disabled, false, "enabled once a draft exists");

  button.click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].draft, "fix the bug in auth");
  const working = root.querySelector('[data-po-new-session="card"]');
  assert.match(working?.textContent ?? "", /Optimizing prompt/);

  resolveInvoke({ optimized: "Fix the bug in auth. Preserve existing behavior unless explicitly asked to change it.", changed: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const proposal = root.querySelector('[data-po-new-session="card"]');
  assert.equal(proposal?.dataset.state, "proposal");
  assert.match(proposal?.textContent ?? "", /Optimized prompt/);
  assert.match(proposal?.textContent ?? "", /Preserve existing behavior/);
  assert.equal(again.style.display, "", "try-another visible after proposal");

  const use = [...proposal.querySelectorAll("button")].find((b) => b.textContent === "Use");
  assert.ok(use);
  use.click();
  assert.match(textarea.value, /Preserve existing behavior/);
  const receipt = root.querySelector('[data-po-new-session="card"]');
  assert.match(receipt?.textContent ?? "", /Accepted/);

  const undo = [...receipt.querySelectorAll("button")].find((b) => b.textContent === "Undo");
  assert.ok(undo);
  undo.click();
  assert.equal(textarea.value, "fix the bug in auth");
  assert.equal(root.querySelector('[data-po-new-session="card"]'), null);

  optimizer.dispose();
});
