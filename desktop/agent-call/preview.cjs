"use strict";

// Standalone local preview. No hosted site, production profile, protocol
// registration, update service or company session is needed to try a call.
const { app, Menu } = require("electron");
const { installCalls, openCallWindow, closeCallWindow } = require("./window.cjs");

app.whenReady().then(() => {
  installCalls();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" },
    { role: "editMenu" },
    { label: "Call", submenu: [
      { label: "New Agent Call…", accelerator: "CmdOrCtrl+Shift+J", click: () => openCallWindow() },
      { label: "End Agent Call", click: closeCallWindow },
    ] },
    { role: "windowMenu" },
  ]));
  openCallWindow();
  app.on("activate", () => openCallWindow());
});
app.on("window-all-closed", () => app.quit());
