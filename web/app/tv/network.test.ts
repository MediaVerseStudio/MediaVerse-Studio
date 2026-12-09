import assert from "node:assert/strict";
import { test } from "node:test";
import { isNetworkConnected, watchNetworkState, type NetworkEnv } from "./network.ts";

test("isNetworkConnected prefers Samsung webapis.network.isConnectedToGateway", () => {
  assert.equal(isNetworkConnected({ network: { isConnectedToGateway: () => false }, navigator: { onLine: true } }), false);
  assert.equal(isNetworkConnected({ network: { isConnectedToGateway: () => true }, navigator: { onLine: false } }), true);
});

test("isNetworkConnected falls back to navigator.onLine when Samsung API is missing or throws", () => {
  assert.equal(isNetworkConnected({ navigator: { onLine: false } }), false);
  assert.equal(isNetworkConnected({ navigator: { onLine: true } }), true);
  assert.equal(
    isNetworkConnected({
      network: {
        isConnectedToGateway() {
          throw new Error("unsupported");
        },
      },
      navigator: { onLine: false },
    }),
    false,
  );
  assert.equal(isNetworkConnected({}), true);
});

test("watchNetworkState listens to Samsung gateway transitions and deduplicates repeated states", () => {
  let cb: ((state: number) => void) | null = null;
  let removedId: number | null = null;
  const seen: boolean[] = [];

  const env: NetworkEnv = {
    network: {
      NetworkState: { GATEWAY_CONNECTED: 4, GATEWAY_DISCONNECTED: 5 },
      addNetworkStateChangeListener(fn) {
        cb = fn;
        return 42;
      },
      removeNetworkStateChangeListener(id) {
        removedId = id;
      },
    },
  };

  const stop = watchNetworkState((connected) => seen.push(connected), env);
  assert.ok(cb);
  const trigger = cb as (state: number) => void;
  trigger(5);
  trigger(5); // duplicate ignored
  trigger(4);
  trigger(4); // duplicate ignored
  trigger(5);
  stop();

  assert.deepEqual(seen, [false, true, false]);
  assert.equal(removedId, 42);
});

test("watchNetworkState falls back to online/offline window events", () => {
  const listeners = new Map<string, Set<() => void>>();
  const seen: boolean[] = [];
  const env: NetworkEnv = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };

  const stop = watchNetworkState((connected) => seen.push(connected), env);
  for (const fn of listeners.get("offline") ?? []) fn();
  for (const fn of listeners.get("online") ?? []) fn();
  stop();
  for (const fn of listeners.get("offline") ?? []) fn();

  assert.deepEqual(seen, [false, true]);
});
