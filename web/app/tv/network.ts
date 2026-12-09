// Network connectivity monitoring for Samsung Smart TV certification (webapis.network + browser online/offline).
// Samsung Seller Office QA tests disconnecting Ethernet/Wi-Fi at startup and mid-playback; this module reports
// gateway status cleanly without throwing when running outside a Samsung TV.

export type SamsungNetworkApi = {
  isConnectedToGateway?(): boolean;
  addNetworkStateChangeListener?(callback: (state: number) => void): number;
  removeNetworkStateChangeListener?(listenerId: number): void;
  NetworkState?: {
    GATEWAY_DISCONNECTED: number;
    GATEWAY_CONNECTED: number;
  };
};

export type NetworkEnv = {
  network?: SamsungNetworkApi;
  navigator?: { onLine?: boolean };
  addEventListener?: (type: "online" | "offline", listener: () => void) => void;
  removeEventListener?: (type: "online" | "offline", listener: () => void) => void;
};

function defaultEnv(): NetworkEnv {
  const win = typeof window !== "undefined" ? (window as unknown as { webapis?: { network?: SamsungNetworkApi }; addEventListener?: NetworkEnv["addEventListener"]; removeEventListener?: NetworkEnv["removeEventListener"] }) : undefined;
  return {
    network: win?.webapis?.network,
    navigator: typeof navigator !== "undefined" ? navigator : undefined,
    addEventListener: win?.addEventListener?.bind(win),
    removeEventListener: win?.removeEventListener?.bind(win),
  };
}

/**
 * Returns true when the TV appears connected to a local network gateway.
 * Uses Samsung's `webapis.network.isConnectedToGateway()` when available, falling back to `navigator.onLine`.
 */
export function isNetworkConnected(env: NetworkEnv = defaultEnv()): boolean {
  try {
    if (typeof env.network?.isConnectedToGateway === "function") {
      return Boolean(env.network.isConnectedToGateway());
    }
  } catch {
    // Older firmware or non-TV environment: fall back to browser status.
  }
  if (typeof env.navigator?.onLine === "boolean") {
    return env.navigator.onLine;
  }
  return true;
}

/**
 * Subscribes to gateway / browser connectivity changes, emitting only when the connected boolean changes.
 * Returns an unsubscribe function.
 */
export function watchNetworkState(onChange: (connected: boolean) => void, env: NetworkEnv = defaultEnv()): () => void {
  let last: boolean | null = null;
  const emit = (connected: boolean): void => {
    if (last === connected) return;
    last = connected;
    onChange(connected);
  };

  let listenerId: number | null = null;
  const api = env.network;
  if (typeof api?.addNetworkStateChangeListener === "function") {
    const connectedValue = api.NetworkState?.GATEWAY_CONNECTED ?? 4;
    const disconnectedValue = api.NetworkState?.GATEWAY_DISCONNECTED ?? 5;
    try {
      listenerId = api.addNetworkStateChangeListener((value) => {
        if (value === disconnectedValue) emit(false);
        else if (value === connectedValue) emit(true);
      });
    } catch {
      listenerId = null;
    }
  }

  const onOnline = (): void => emit(true);
  const onOffline = (): void => emit(false);
  env.addEventListener?.("online", onOnline);
  env.addEventListener?.("offline", onOffline);

  return () => {
    if (listenerId !== null && typeof api?.removeNetworkStateChangeListener === "function") {
      try {
        api.removeNetworkStateChangeListener(listenerId);
      } catch {
        // Ignore teardown error.
      }
    }
    env.removeEventListener?.("online", onOnline);
    env.removeEventListener?.("offline", onOffline);
  };
}
