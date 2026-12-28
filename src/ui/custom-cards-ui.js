/* The form of a deck made card by card. */
(() => {
  const $ = (id) => document.getElementById(id);

  const input = $("custom-card-search"),
    state = $("custom-search-state"),
    search = FoundCards.bindSearch(input, { state });
  // On a phone the quantity would bring the keyboard back over the button.
  input.addEventListener("cardchosen", () =>
    $(matchMedia("(pointer: coarse)").matches
      ? "custom-card-add"
      : "custom-card-qty"
    ).focus(),
  );
  $("imp-custom").addEventListener("click", async () => {
    try {
      await SessionUI.createCustomDeck();
      // From the import panel, the next step is the card name.
      if (!$("controls").hidden) $("close-import").click();
      input.focus();
    } catch (error) {
      state.textContent = error.message;
    }
  });
  $("custom-card-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim(),
      qty = Number($("custom-card-qty").value);
    if (!name || !Number.isSafeInteger(qty) || qty < 1 || qty > 10000) return;
    search.close();
    $("custom-card-add").disabled = true;
    state.textContent = t("workbench.addingCard");
    try {
      await SessionUI.run(() => addCustomCard(name, qty));
      input.value = "";
      $("custom-card-qty").value = "1";
      state.textContent = t("workbench.cardAdded", { name });
      input.focus();
    } catch (error) {
      hideStatus();
      state.textContent = friendlyError(error);
    } finally {
      $("custom-card-add").disabled = false;
    }
  });
})();
