/* One short-lived notice with "Undo" for actions that used to ask first. */
(function (root) {
  "use strict";
  const DURATION = 8000;
  // Where Ctrl+Z already means something else.
  const isTextField = (node) =>
    !!node &&
    !!(
      node.isContentEditable ||
      node.tagName === "TEXTAREA" ||
      node.tagName === "SELECT" ||
      (node.tagName === "INPUT" &&
        !/^(button|checkbox|radio|range|submit|reset|file|color)$/i.test(
          node.type || "text",
        ))
    );
  // The state without the page: what is pending and when the notice goes.
  function createUndo(view, timers = globalThis) {
    let action = null,
      timer = null;
    const stop = () => {
      if (timer != null) timers.clearTimeout(timer);
      timer = null;
    };
    const api = {
      push({ text, undo }) {
        action = { text, undo };
        view.show(text);
        api.resume();
      },
      // The notice makes room for something that matters more, and Ctrl+Z still reaches it.
      hide() {
        stop();
        view.hide();
      },
      // Held while the pointer or the focus is on the notice.
      hold: stop,
      resume() {
        stop();
        if (action) timer = timers.setTimeout(() => view.hide(), DURATION);
      },
      // The notice leaves after a while; Ctrl+Z still reaches the last action.
      async run() {
        const pending = action;
        if (!pending) return false;
        action = null;
        stop();
        view.hide();
        try {
          await pending.undo();
        } catch (error) {
          // Something else was running; the action can be tried again.
          action ||= pending;
          view.show(action.text);
          api.resume();
          throw error;
        }
        return true;
      },
      get pending() {
        return !!action;
      },
    };
    return api;
  }
  if (typeof module === "object" && module.exports) {
    module.exports = { createUndo, isTextField, DURATION };
    return;
  }

  const node = (tag, className) => {
    const el = document.createElement(tag);
    el.className = className;
    return el;
  };
  const toast = node("div", "imp-toast"),
    label = node("span", "imp-toast-text"),
    button = node("button", "imp-toast-action"),
    // Stays in the page so screen readers hear the text when it changes.
    status = node("div", "imp-sr");
  toast.setAttribute("popover", "manual");
  status.setAttribute("role", "status");
  button.type = "button";
  toast.append(label, button);
  document.body.append(toast, status);
  const isOpen = () => toast.matches(":popover-open");
  const undo = createUndo({
    show(text) {
      label.textContent = text;
      button.textContent = t("undo.action");
      status.textContent = text;
      // Inside the open library a click on the notice does not close it.
      const host =
        document.querySelector("dialog[open]") ||
        document.querySelector("#library-panel:popover-open") ||
        document.body;
      if (isOpen()) toast.hidePopover();
      if (toast.parentNode !== host) host.append(toast);
      toast.showPopover();
    },
    hide() {
      status.textContent = "";
      if (isOpen()) toast.hidePopover();
    },
  });
  const run = () => undo.run().catch((error) => console.error("Undo:", error));
  button.addEventListener("click", run);
  toast.addEventListener("pointerenter", () => undo.hold());
  toast.addEventListener("pointerleave", () => undo.resume());
  toast.addEventListener("focusin", () => undo.hold());
  toast.addEventListener("focusout", () => undo.resume());
  // Closing the panel or dialog that holds the notice must not take it along.
  const leave = (event) => {
    if (event.target === toast || !event.target.contains?.(toast)) return;
    if (event.type === "toggle" && event.newState !== "closed") return;
    const open = isOpen();
    document.body.append(toast);
    if (open) toast.showPopover();
  };
  document.addEventListener("toggle", leave, true);
  document.addEventListener("close", leave, true);
  document.addEventListener("keydown", (event) => {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.shiftKey ||
      event.altKey ||
      event.key.toLowerCase() !== "z" ||
      !undo.pending ||
      isTextField(event.target)
    )
      return;
    event.preventDefault();
    run();
  });
  root.Undo = undo;
})(globalThis);
