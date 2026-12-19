/** The system the program runs on, for wording: "Windows" or "Linux". */
export function systemName(agent: string = globalThis.navigator?.userAgent ?? ""): "Windows" | "Linux" {
  return /linux|x11/i.test(agent) ? "Linux" : "Windows";
}

export const onLinux = (): boolean => systemName() === "Linux";
