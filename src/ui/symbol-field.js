"use strict";

/* A text field where the game symbols show as they do on the cards. To whoever
 * uses it the value is plain text, with {T} for each of them. */
function symbolField(field, { max }) {
  let tap = "now",
    last = null; // where the cursor was, for the picker
  const active = () => document.activeElement === field,
    // It may depend on what is written elsewhere.
    most = () => (typeof max === "function" ? max() : max);

  /* ---- From text to what is shown, and back ---- */

  function picture(code) {
    const image = new Image();
    image.className = CardSymbols.BARE.has(code) ? "symbol bare" : "symbol";
    image.alt = `{${code}}`;
    image.draggable = false;
    image.src = CardSymbols.pictureOf(code, tap);
    return image;
  }
  function shown(text) {
    const all = document.createDocumentFragment();
    for (const piece of CardSymbols.split(text)) {
      if (piece.symbol) all.append(picture(piece.symbol));
      else
        piece.text.split("\n").forEach((line, i) => {
          if (i) all.append(document.createElement("br"));
          if (line) all.append(line);
        });
    }
    return all;
  }
  const written = (node) =>
    [...node.childNodes]
      .map((child, i) => {
        if (child.nodeType === Node.TEXT_NODE) return child.data;
        if (child.nodeName === "BR") return "\n";
        if (child.nodeName === "IMG") return child.alt;
        return (i && /^(DIV|P)$/.test(child.nodeName) ? "\n" : "") + written(child);
      })
      .join("");
  const value = () => written(field).replaceAll("\u00a0", " ");

  /* ---- Writing ---- */

  // The browser's own insertion is what Ctrl+Z knows how to take back.
  function insert(text) {
    const room = most() - value().length + String(getSelection()).length,
      holder = document.createElement("div");
    holder.append(shown(text.replace(/\r\n?/g, "\n").slice(0, Math.max(0, room))));
    if (holder.innerHTML) document.execCommand("insertHTML", false, holder.innerHTML);
  }
  // A symbol typed as {T} turns into its picture at the last sign.
  function convert() {
    const selection = getSelection(),
      { anchorNode: node, anchorOffset: at } = selection;
    if (!selection.isCollapsed || node?.nodeType !== Node.TEXT_NODE || !field.contains(node)) return;
    const typed = /\{([^{}\s]{1,8})\}$/.exec(node.data.slice(0, at)),
      code = typed && CardSymbols.named(typed[1]);
    if (!code) return;
    selection.setBaseAndExtent(node, at - typed[0].length, node, at);
    document.execCommand("insertHTML", false, picture(code).outerHTML);
  }
  field.addEventListener("beforeinput", (e) => {
    const { inputType: type } = e;
    if (type === "insertParagraph") {
      e.preventDefault();
      document.execCommand("insertLineBreak");
    } else if (type.startsWith("format")) e.preventDefault();
    else if (type === "insertFromPaste" || type === "insertFromDrop") {
      const text = e.dataTransfer?.getData("text/plain");
      e.preventDefault();
      if (text) insert(text);
    } else if (type === "insertText" && getSelection().isCollapsed && value().length >= most())
      e.preventDefault();
  });
  field.addEventListener("input", (e) => {
    if (!e.isComposing && e.inputType === "insertText") convert();
  });
  field.addEventListener("compositionend", convert);
  for (const type of ["copy", "cut"])
    field.addEventListener(type, (e) => {
      const selection = getSelection();
      if (selection.isCollapsed) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", written(selection.getRangeAt(0).cloneContents()));
      if (type === "cut") document.execCommand("delete");
    });
  document.addEventListener("selectionchange", () => {
    const selection = getSelection();
    if (active() && selection.rangeCount && field.contains(selection.anchorNode))
      last = selection.getRangeAt(0).cloneRange();
  });

  return {
    get value() {
      return value();
    },
    set value(text) {
      last = null;
      field.replaceChildren(shown(text));
    },
    // The tap symbol of the time of the card.
    set tap(style) {
      tap = style;
    },
    active,
    focus: () => field.focus(),
    // Another text in the place of this one, that Ctrl+Z takes back.
    write(text) {
      field.focus({ preventScroll: true });
      getSelection().selectAllChildren(field);
      if (text) insert(text);
      else document.execCommand("delete");
    },
    // Puts a symbol where the cursor is, or was.
    put(code) {
      if (value().length + code.length + 2 > most()) return;
      if (!active()) {
        const selection = getSelection(),
          range = last || document.createRange();
        if (!last) {
          range.selectNodeContents(field);
          range.collapse(false);
        }
        field.focus({ preventScroll: true });
        selection.removeAllRanges();
        selection.addRange(range);
      }
      document.execCommand("insertHTML", false, picture(code).outerHTML);
    },
  };
}

/* The symbols to choose from: a row of buttons that is one stop for the Tab
 * key, with the arrows going through it. */
function symbolPicker(row, groups, put) {
  const buttons = [];
  const made = (code) => {
    const button = document.createElement("button"),
      image = new Image();
    button.type = "button";
    button.dataset.symbol = code;
    button.title = `{${code}}`;
    button.setAttribute("aria-label", code);
    button.tabIndex = -1;
    image.alt = "";
    if (CardSymbols.BARE.has(code)) image.className = "bare";
    image.loading = "lazy";
    image.src = CardSymbols.pictureOf(code);
    button.append(image);
    buttons.push(button);
    return button;
  };
  for (const codes of groups) {
    const group = document.createElement("div");
    group.className = "symbol-group";
    group.append(...codes.map(made));
    row.append(group);
  }
  buttons[0].tabIndex = 0;
  row.setAttribute("role", "toolbar");
  // The field keeps the cursor, and the phone its keyboard.
  row.addEventListener("mousedown", (e) => e.preventDefault());
  row.addEventListener("click", (e) => {
    const code = e.target.closest("button")?.dataset.symbol;
    if (code) put(code);
  });
  row.addEventListener("keydown", (e) => {
    const at = buttons.indexOf(e.target),
      to = {
        ArrowRight: (at + 1) % buttons.length,
        ArrowLeft: (at + buttons.length - 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    buttons[at].tabIndex = -1;
    buttons[to].tabIndex = 0;
    buttons[to].focus();
  });
}
