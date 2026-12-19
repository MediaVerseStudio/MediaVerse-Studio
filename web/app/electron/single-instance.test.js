const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { holdSingleInstance } = require("./single-instance");

function fakeApp(free) {
  const app = new EventEmitter();
  app.requestSingleInstanceLock = () => free;
  app.relaunched = 0;
  app.relaunch = () => { app.relaunched += 1; };
  return app;
}

test("a second copy is told to stop and listens for nothing", () => {
  const app = fakeApp(false);
  assert.equal(holdSingleInstance(app, { showWindow: () => assert.fail("no window here"), isQuitting: () => false }), false);
  assert.equal(app.listenerCount("second-instance"), 0);
});

test("starting the program again brings the open window forward", () => {
  const app = fakeApp(true);
  let shown = 0;
  assert.equal(holdSingleInstance(app, { showWindow: () => { shown += 1; }, isQuitting: () => false }), true);
  app.emit("second-instance");
  app.emit("second-instance");
  assert.equal(shown, 2);
  assert.equal(app.relaunched, 0);
});

test("started again while closing, it opens once more afterwards", () => {
  const app = fakeApp(true);
  holdSingleInstance(app, { showWindow: () => assert.fail("the window is going"), isQuitting: () => true });
  app.emit("second-instance");
  app.emit("second-instance");
  assert.equal(app.relaunched, 1);
});
