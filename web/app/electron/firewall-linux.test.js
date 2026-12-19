const assert = require("node:assert/strict");
const test = require("node:test");
const { commandsFor, createLinuxFirewall, homeNetworks } = require("./firewall-linux");

const SHARE = [{ port: 47800, protocol: "tcp" }];

/** A pretend computer: which files and program answers it has, and what was run. */
function computer({ files = {}, answers = {} }) {
  const ran = [];
  const firewall = createLinuxFirewall({
    remembered: "rules.json",
    runProgram: async (program, args) => {
      const line = [program, ...args].join(" ");
      ran.push(line);
      return { code: answers[line] ?? (program === "pkexec" ? 0 : -1), output: "" };
    },
    readFile: (file) => {
      if (!(file in files)) throw new Error("no such file");
      return files[file];
    },
    writeFile: (file, text) => { files[file] = text; },
    networks: () => ["192.168.1.0/24"],
  });
  return { firewall, ran, files };
}

test("only private networks count as home", () => {
  const entry = (address, netmask, bits, extra = {}) => ({ address, netmask, cidr: `${address}/${bits}`, family: "IPv4", internal: false, ...extra });
  assert.deepEqual(
    homeNetworks({
      lo: [entry("127.0.0.1", "255.0.0.0", 8, { internal: true })],
      wlan0: [entry("192.168.1.37", "255.255.255.0", 24), { address: "fe80::1", netmask: "ffff::", cidr: "fe80::1/64", family: "IPv6", internal: false }],
      eth0: [entry("172.20.5.9", "255.255.240.0", 20)],
      vpn: [entry("100.80.1.2", "255.192.0.0", 10)],
    }),
    ["172.20.0.0/20", "192.168.1.0/24"],
  );
});

test("no firewall switched on means nothing is blocked", async () => {
  const { firewall } = computer({ files: { "/etc/ufw/ufw.conf": "ENABLED=no\n" } });
  assert.equal((await firewall.check(SHARE)).blocked, false);
  assert.equal(await firewall.allow(SHARE), true);
});

test("ufw: the rule is offered, added through the password prompt and remembered", async () => {
  const { firewall, ran } = computer({ files: { "/etc/ufw/ufw.conf": "# comment\nENABLED=yes\n" } });
  const before = await firewall.check(SHARE);
  assert.equal(before.blocked, true);
  assert.equal(before.command, "sudo ufw allow proto tcp from 192.168.1.0/24 to any port 47800");
  assert.equal(await firewall.allow(SHARE), true);
  assert.ok(ran.includes("pkexec ufw allow proto tcp from 192.168.1.0/24 to any port 47800"));
  assert.equal((await firewall.check(SHARE)).blocked, false);
  assert.equal((await firewall.check([{ port: 8096, protocol: "tcp" }])).blocked, true, "another port is still closed");
});

test("ufw: a refused password prompt changes nothing", async () => {
  const { firewall, files } = computer({ files: { "/etc/ufw/ufw.conf": "ENABLED=yes" }, answers: { "pkexec ufw allow proto tcp from 192.168.1.0/24 to any port 47800": 126 } });
  assert.equal(await firewall.allow(SHARE), false);
  assert.equal(files["rules.json"], undefined);
});

test("firewalld is asked whether the port is open", async () => {
  const open = computer({ answers: { "firewall-cmd --state": 0, "firewall-cmd --query-port=47800/tcp": 0 } });
  assert.equal((await open.firewall.check(SHARE)).blocked, false);
  const closed = computer({ answers: { "firewall-cmd --state": 0, "firewall-cmd --query-port=47800/tcp": 1 } });
  assert.equal((await closed.firewall.check(SHARE)).blocked, true);
  assert.deepEqual(commandsFor("firewalld", SHARE, []), [["firewall-cmd", "--permanent", "--add-port=47800/tcp"], ["firewall-cmd", "--add-port=47800/tcp"]]);
});

test("multiple firewall commands use a single pkexec prompt and damaged rules.json is tolerated", async () => {
  const twoPorts = [{ port: 8096, protocol: "tcp" }, { port: 7359, protocol: "udp" }];
  const { firewall, ran } = computer({ files: { "/etc/ufw/ufw.conf": "ENABLED=yes\n", "rules.json": "{}" } });
  assert.equal((await firewall.check(twoPorts)).blocked, true);
  assert.equal(await firewall.allow(twoPorts), true);
  const prompts = ran.filter((line) => line.startsWith("pkexec "));
  assert.equal(prompts.length, 1);
  assert.equal((await firewall.check(twoPorts)).blocked, false);
});
