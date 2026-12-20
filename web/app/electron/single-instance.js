// One copy of the program at a time: two would write the same library, settings and databases at once, and the second could not share music with the TV (the
// port is taken). Electron's own lock is used, which belongs to the data folder, so a copy started with another data folder (tools/start-mediaverse.ps1 -Fresh,
// the check scripts) still runs beside it. Starting the program again brings the open window forward instead.

/**
 * Returns false when another copy is already running: this one must stop then, before it opens anything.
 * `showWindow` brings the window forward; `isQuitting` says whether this copy is on its way out.
 */
function holdSingleInstance(app, { showWindow, isQuitting }) {
  if (!app.requestSingleInstanceLock()) return false;
  let again = false;
  app.on("second-instance", () => {
    if (!isQuitting()) {
      showWindow();
      return;
    }
    // Started again while this copy is closing: open once more as soon as it has gone, or the person would be left with nothing.
    if (!again) app.relaunch();
    again = true;
  });
  return true;
}

module.exports = { holdSingleInstance };
