// The Linux side of firewall.js: ufw (Ubuntu, Mint, Debian) and firewalld (Fedora, openSUSE). Most desktops have no firewall
// switched on, and then nothing is said. Where one is on, the same narrow rule as on Windows is offered: the needed ports
// only, and with ufw from the home networks this computer is on only. Adding it uses the system's own password prompt
// (pkexec); nothing is changed without it, and the page also shows the command for doing it by hand.

const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");

const UFW_CONFIG = "/etc/ufw/ufw.conf";

/** Runs a program without a shell; resolves with its exit code and output, never rejects. */
function run(program, args, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    execFile(program, args, { timeout: timeoutMs }, (error, stdout) => resolve({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, output: String(stdout ?? "") }));
  });
}

const isPrivate = ([a, b]) => a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);

/** The private IPv4 networks this computer is on, such as "192.168.1.0/24". */
function homeNetworks(interfaces = os.networkInterfaces()) {
  const found = new Set();
  for (const address of Object.values(interfaces).flat()) {
    if (!address || address.internal || address.family !== "IPv4" || !address.cidr) continue;
    const parts = address.address.split(".").map(Number);
    if (!isPrivate(parts)) continue;
    const mask = address.netmask.split(".").map(Number);
    found.add(`${parts.map((part, i) => part & mask[i]).join(".")}/${address.cidr.split("/")[1]}`);
  }
  return [...found].sort();
}

/** The firewall's commands for opening `ports` (such as `{ port: 8096, protocol: "tcp" }`), as lists of arguments. */
function commandsFor(kind, ports, networks) {
  if (kind === "firewalld") {
    const open = ports.map(({ port, protocol }) => `--add-port=${Number(port)}/${protocol}`);
    return [["firewall-cmd", "--permanent", ...open], ["firewall-cmd", ...open]];
  }
  const from = networks.length ? networks : ["any"];
  return ports.flatMap(({ port, protocol }) => from.map((network) => ["ufw", "allow", "proto", protocol, "from", network, "to", "any", "port", String(Number(port))]));
}

/** Refuses any token with shell metacharacters before joining multiple commands under one pkexec prompt. */
function safeWord(word) {
  const text = String(word);
  if (!/^[A-Za-z0-9_./:=-]+$/.test(text)) throw new Error(`unexpected firewall argument: ${text}`);
  return text;
}

/**
 * `remembered` is a file that lists the rules added through this program: ufw tells its rules to the administrator only, so
 * there is no other way to know that the ports are open already.
 */
function createLinuxFirewall({ remembered, runProgram = run, readFile = (file) => fs.readFileSync(file, "utf8"), writeFile = fs.writeFileSync, networks = homeNetworks }) {
  const rulesAdded = () => {
    try {
      const parsed = JSON.parse(readFile(remembered));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  async function activeKind() {
    try {
      if (/^\s*ENABLED\s*=\s*"?yes/im.test(readFile(UFW_CONFIG))) return "ufw";
    } catch {
      // no ufw here
    }
    const state = await runProgram("firewall-cmd", ["--state"]);
    return state.code === 0 ? "firewalld" : null;
  }

  async function check(ports) {
    const kind = await activeKind();
    if (!kind) return { blocked: false, categories: [] };
    const commands = commandsFor(kind, ports, networks());
    const command = commands.map((words) => `sudo ${words.join(" ")}`).join(" && ");
    if (kind === "firewalld") {
      const answers = await Promise.all(ports.map(({ port, protocol }) => runProgram("firewall-cmd", [`--query-port=${Number(port)}/${protocol}`])));
      return { blocked: answers.some((answer) => answer.code !== 0), categories: [], command };
    }
    const added = rulesAdded();
    return { blocked: !commands.every((words) => added.includes(words.join(" "))), categories: [], command };
  }

  async function allow(ports) {
    const kind = await activeKind();
    if (!kind) return true;
    const commands = commandsFor(kind, ports, networks());
    if (commands.length === 0) return true;
    // Run every command in a single pkexec prompt so the person is asked for their password once and cancelling leaves nothing half-applied.
    const done = commands.length === 1
      ? await runProgram("pkexec", commands[0], 120_000)
      : await runProgram("pkexec", ["/bin/sh", "-ec", commands.map((words) => words.map(safeWord).join(" ")).join(" && ")], 120_000);
    if (done.code !== 0) return false;
    if (kind === "ufw") {
      const added = new Set(rulesAdded());
      for (const words of commands) added.add(words.join(" "));
      writeFile(remembered, JSON.stringify([...added]));
    }
    return !(await check(ports)).blocked;
  }

  return { check, allow };
}

module.exports = { createLinuxFirewall, homeNetworks, commandsFor };
