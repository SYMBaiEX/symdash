"use strict";

const retryButton = document.querySelector("#retry");
const browserButton = document.querySelector("#browser");
const status = document.querySelector("#status");

retryButton?.addEventListener("click", () => {
  retryButton.disabled = true;
  status.textContent = "Reconnecting…";
  window.spacecaseDesktop?.retry();
  window.setTimeout(() => {
    retryButton.disabled = false;
  }, 2500);
});

browserButton?.addEventListener("click", () => {
  window.spacecaseDesktop?.openInBrowser();
});
