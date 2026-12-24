const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
    pencilSparkles: [
        "M10 3H8",
        "m15.007 5.008 3.987 3.986",
        "M20 15v4",
        "M21.174 6.813a2.82 2.82 0 0 0-3.986-3.987L3.842 16.175a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
        "M22 17h-4",
        "M4 5v4",
        "M6 7H2",
        "M9 2v2",
    ],
    refresh: ["M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8", "M21 3v5h-5"],
    check: ["M20 6 9 17l-5-5"],
    alert: [
        "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",
        "M12 9v4",
        "M12 17h.01",
    ],
};
function icon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ICONS[name]) {
        const path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("d", d);
        svg.appendChild(path);
    }
    return svg;
}
function setNativeTextareaValue(textarea, value) {
    const proto = Object.getPrototypeOf(textarea);
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value") ??
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
    if (descriptor?.set) {
        descriptor.set.call(textarea, value);
    }
    else {
        textarea.value = value;
    }
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
}
function randomId() {
    return typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : "po-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}
function errorText(error) {
    return error instanceof Error ? error.message : String(error);
}
export function installNewSessionOptimizer(options) {
    const controllers = new WeakMap();
    const wiredTextareas = new WeakSet();
    let observer;
    let scheduled = false;
    let disposed = false;
    const scan = () => {
        if (disposed)
            return;
        for (const root of Array.from(document.querySelectorAll(".new-session-page__composer"))) {
            let controller = controllers.get(root);
            if (!controller) {
                controller = new ComposerController(root, options);
                controllers.set(root, controller);
            }
            controller.sync(wiredTextareas);
        }
    };
    const schedule = () => {
        if (scheduled || disposed)
            return;
        scheduled = true;
        const run = () => {
            scheduled = false;
            scan();
        };
        if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(run);
        }
        else {
            setTimeout(run, 16);
        }
    };
    const start = () => {
        if (disposed || observer)
            return;
        scan();
        observer = new MutationObserver(schedule);
        observer.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
    }
    else {
        start();
    }
    return {
        refresh: () => scan(),
        dispose: () => {
            disposed = true;
            observer?.disconnect();
            observer = undefined;
        },
    };
}
class ComposerController {
    root;
    options;
    button;
    againButton;
    card;
    busy = false;
    generation = 0;
    requestId = "";
    proposals = [];
    undoState;
    constructor(root, options) {
        this.root = root;
        this.options = options;
    }
    textarea() {
        const textarea = this.root.querySelector("textarea");
        return textarea ?? undefined;
    }
    sync(wired) {
        if (!this.options.isEnabled()) {
            this.removeControls();
            return;
        }
        const textarea = this.textarea();
        if (!textarea)
            return;
        if (!wired.has(textarea)) {
            wired.add(textarea);
            textarea.addEventListener("input", () => this.updateControls());
        }
        this.ensureButtons();
        this.updateControls();
    }
    ensureButtons() {
        const lead = this.root.querySelector(".agent-chat__composer-lead");
        if (!lead)
            return;
        if (!this.button) {
            this.button = this.createButton("optimize", "Optimize prompt", "pencilSparkles", () => {
                void this.run(false);
            });
        }
        if (!this.againButton) {
            this.againButton = this.createButton("again", "Try another rewrite", "refresh", () => {
                void this.run(true);
            });
        }
        if (!this.button.isConnected || !this.againButton.isConnected) {
            const anchor = lead.querySelector(".agent-chat__attach-menu");
            if (!anchor)
                return;
            if (!this.button.isConnected) {
                anchor.insertAdjacentElement("afterend", this.button);
            }
            if (!this.againButton.isConnected && this.button.isConnected) {
                this.button.insertAdjacentElement("afterend", this.againButton);
            }
        }
    }
    createButton(kind, label, iconName, onClick) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "agent-chat__input-btn agent-chat__composer-action";
        button.setAttribute("aria-label", label);
        button.setAttribute("title", label);
        button.dataset.poNewSession = kind;
        button.appendChild(icon(iconName));
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            onClick();
        });
        return button;
    }
    updateControls() {
        const textarea = this.textarea();
        const empty = !textarea || !textarea.value.trim();
        if (this.button) {
            this.button.disabled = this.busy || empty;
        }
        if (this.againButton) {
            const hidden = this.proposals.length === 0;
            this.againButton.hidden = hidden;
            this.againButton.style.display = hidden ? "none" : "";
            this.againButton.disabled = this.busy || empty;
        }
    }
    removeControls() {
        this.generation += 1;
        this.busy = false;
        this.button?.remove();
        this.againButton?.remove();
        this.button = undefined;
        this.againButton = undefined;
        this.removeCard();
    }
    removeCard() {
        this.card?.remove();
        this.card = undefined;
    }
    placeCard(element) {
        this.removeCard();
        this.card = element;
        const input = this.root.querySelector(".agent-chat__input");
        if (input) {
            this.root.insertBefore(element, input);
        }
        else {
            this.root.prepend(element);
        }
    }
    band(iconName, text) {
        const band = document.createElement("div");
        band.className = "agent-chat__composer-status-band";
        const iconEl = document.createElement("span");
        iconEl.className = "agent-chat__composer-status-icon";
        iconEl.setAttribute("aria-hidden", "true");
        iconEl.appendChild(icon(iconName));
        const textEl = document.createElement("span");
        textEl.className = "agent-chat__composer-status-text";
        textEl.textContent = text;
        band.append(iconEl, textEl);
        return { band, textEl };
    }
    buttonEl(text, className, onClick) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = text;
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            onClick();
        });
        return button;
    }
    renderWorking() {
        const element = document.createElement("div");
        element.className = "agent-chat__composer-status agent-chat__composer-task";
        element.dataset.state = "working";
        element.setAttribute("role", "status");
        element.dataset.poNewSession = "card";
        const { band, textEl } = this.band("pencilSparkles", "Optimizing prompt…");
        textEl.classList.add("text-shimmer");
        band.appendChild(this.buttonEl("Cancel", "btn btn--sm btn--ghost", () => this.cancel()));
        const steps = document.createElement("div");
        steps.className = "agent-chat__composer-task-steps mono muted";
        const step = document.createElement("span");
        step.textContent = "• Rewriting draft";
        steps.appendChild(step);
        element.append(band, steps);
        this.placeCard(element);
    }
    renderProposal(title, text) {
        const element = document.createElement("div");
        element.className = "agent-chat__composer-status agent-chat__composer-task";
        element.dataset.state = "proposal";
        element.setAttribute("role", "region");
        element.setAttribute("aria-label", title);
        element.dataset.poNewSession = "card";
        const { band } = this.band("pencilSparkles", title);
        band.appendChild(this.buttonEl("Dismiss", "btn btn--sm btn--ghost", () => this.dismiss()));
        band.appendChild(this.buttonEl("Use", "btn btn--sm primary", () => {
            const textarea = this.textarea();
            if (textarea)
                this.accept(text);
        }));
        const body = document.createElement("p");
        body.className = "chat-queue__text";
        body.textContent = text;
        element.append(band, body);
        this.placeCard(element);
    }
    renderFailure(message) {
        const element = document.createElement("div");
        element.className = "agent-chat__composer-status agent-chat__composer-task";
        element.dataset.state = "failed";
        element.dataset.tone = "danger";
        element.setAttribute("role", "alert");
        element.dataset.poNewSession = "card";
        const { band, textEl } = this.band("alert", "Couldn't finish");
        band.appendChild(this.buttonEl("Dismiss", "btn btn--sm btn--ghost", () => this.dismiss()));
        element.appendChild(band);
        const body = document.createElement("p");
        body.className = "chat-queue__text muted";
        body.textContent = message;
        element.appendChild(body);
        const retry = this.buttonEl("Try again", "btn btn--sm", () => {
            void this.run(this.proposals.length > 0);
        });
        body.appendChild(document.createTextNode(" "));
        element.appendChild(retry);
        this.placeCard(element);
    }
    renderReceipt() {
        const element = document.createElement("div");
        element.className =
            "agent-chat__composer-status agent-chat__composer-task--receipt";
        element.setAttribute("role", "status");
        element.dataset.poNewSession = "card";
        const { band } = this.band("check", "Accepted");
        const detail = document.createElement("span");
        detail.className = "agent-chat__composer-status-text";
        detail.textContent = "Optimized prompt applied to draft";
        band.appendChild(detail);
        band.appendChild(this.buttonEl("Undo", "btn btn--sm btn--ghost", () => this.undo()));
        element.appendChild(band);
        this.placeCard(element);
    }
    dismiss() {
        this.generation += 1;
        if (this.busy && this.requestId) {
            this.options.cancelRequest(this.requestId);
        }
        this.busy = false;
        this.removeCard();
        this.updateControls();
    }
    cancel() {
        if (this.requestId) {
            this.options.cancelRequest(this.requestId);
        }
        this.dismiss();
    }
    accept(text) {
        const textarea = this.textarea();
        if (!textarea)
            return;
        const before = textarea.value;
        if (before === text) {
            this.removeCard();
            return;
        }
        this.undoState = { before };
        setNativeTextareaValue(textarea, text);
        this.renderReceipt();
        this.updateControls();
    }
    undo() {
        const textarea = this.textarea();
        const state = this.undoState;
        if (!textarea || !state) {
            this.removeCard();
            return;
        }
        this.undoState = undefined;
        setNativeTextareaValue(textarea, state.before);
        this.removeCard();
        this.updateControls();
    }
    async run(another) {
        if (this.busy)
            return;
        const textarea = this.textarea();
        if (!textarea)
            return;
        const original = textarea.value;
        if (!original.trim())
            return;
        const generation = ++this.generation;
        const requestId = randomId();
        this.requestId = requestId;
        this.busy = true;
        this.renderWorking();
        this.updateControls();
        try {
            const previousSuggestions = another ? [...this.proposals] : [];
            const result = await this.options.invokeOptimize({
                draft: original,
                requestId,
                ...(previousSuggestions.length > 0 ? { previousSuggestions } : {}),
            });
            if (generation !== this.generation)
                return;
            this.busy = false;
            const current = this.textarea()?.value ?? original;
            if (current !== original) {
                this.renderProposal("Draft changed while optimizing — keep your edits", current);
            }
            else if (!result.changed) {
                this.renderProposal(another ? "No different alternative — keep your draft" : "No changes needed — draft is already clear", original);
            }
            else {
                this.proposals = [...this.proposals, result.optimized].slice(-10);
                this.renderProposal("Optimized prompt — click ↻ for another", result.optimized);
            }
        }
        catch (error) {
            if (generation !== this.generation)
                return;
            this.busy = false;
            this.renderFailure(errorText(error));
        }
        finally {
            if (generation === this.generation)
                this.updateControls();
        }
    }
}
