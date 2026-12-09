const test = require("node:test");
const assert = require("node:assert/strict");
const { castQuery, createGoogleCast, verifyCastPeerCertificate, createFramer, decodeMessage, devicesFrom, encodeMessage, encodeName, frame, parseAnswer, NS } = require("./googlecast");

test("a Cast message reads back as written, and messages split across chunks are framed", () => {
  const bytes = encodeMessage({ destination: "web-5", namespace: NS.media, data: { type: "LOAD", requestId: 7, title: "Ünïcode ♪" } });
  const read = decodeMessage(bytes);
  assert.equal(read.source, "sender-0");
  assert.equal(read.destination, "web-5");
  assert.equal(read.namespace, NS.media);
  assert.deepEqual(JSON.parse(read.text), { type: "LOAD", requestId: 7, title: "Ünïcode ♪" });
  // Known bytes: field 1 (protocol version 0) comes first as 08 00.
  assert.deepEqual([...bytes.subarray(0, 2)], [0x08, 0x00]);
  const got = [];
  const feed = createFramer((m) => got.push(decodeMessage(m).destination));
  const stream = Buffer.concat([frame(encodeMessage({ destination: "a", namespace: "n", data: {} })), frame(encodeMessage({ destination: "b", namespace: "n", data: {} }))]);
  feed(stream.subarray(0, 5));
  feed(stream.subarray(5, 30));
  feed(stream.subarray(30));
  assert.deepEqual(got, ["a", "b"]);
  assert.throws(() => decodeMessage(Buffer.from([0x12, 0x50, 0x41])), /truncated/);
});

test("the mDNS question, and devices read from an answer", () => {
  const query = castQuery();
  assert.equal(query.readUInt16BE(4), 1, "one question");
  assert.ok(query.includes(Buffer.from("_googlecast")));
  // An answer: PTR -> instance, SRV -> port and host, TXT -> name and model, A -> address (with name compression).
  const header = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 4, 0, 0, 0, 0]);
  const service = encodeName("_googlecast._tcp.local");
  const record = (name, type, data) => {
    const meta = Buffer.alloc(10);
    meta.writeUInt16BE(type, 0);
    meta.writeUInt16BE(1, 2);
    meta.writeUInt32BE(120, 4);
    meta.writeUInt16BE(data.length, 8);
    return Buffer.concat([name, meta, data]);
  };
  const instance = encodeName("Den-TV-077570._googlecast._tcp.local");
  const hostName = encodeName("077570.local");
  const srv = Buffer.concat([Buffer.from([0, 0, 0, 0, 0x1f, 0x49]), hostName]); // port 8009
  const txtEntries = ["id=0123456789ab", "fn=Den TV", "md=Smart TV Pro"].map((e) => Buffer.concat([Buffer.from([Buffer.byteLength(e)]), Buffer.from(e)]));
  const answer = Buffer.concat([
    header,
    record(service, 12, instance),
    record(instance, 33, srv),
    record(instance, 16, Buffer.concat(txtEntries)),
    record(Buffer.from([0xc0, 12 + service.length + 10 + instance.length + instance.length + 10 + 6]), 1, Buffer.from([192, 168, 68, 75])),
  ]);
  const records = parseAnswer(answer);
  assert.deepEqual(records.map((r) => r.type), ["PTR", "SRV", "TXT", "A"]);
  assert.equal(records[3].name, "077570.local", "a compressed name is followed");
  assert.deepEqual(devicesFrom(records, "192.168.68.75"), [{ id: "cast:0123456789ab", name: "Den TV", model: "Smart TV Pro", host: "192.168.68.75", port: 8009 }]);
  assert.deepEqual(devicesFrom(records.slice(0, 3), "8.8.8.8"), [], "only home-network devices");
});

/** A stand-in Cast device that records what it is asked. */
function standIn(controlType) {
  const sent = [];
  let stream = { level: 1, muted: false };
  let held = null; // set by a test to keep the next volume reading waiting
  const connection = {
    closed: false,
    listeners: new Set(),
    connectedTo: new Set(),
    sendTo() {},
    close() {},
    async request(destination, namespace, data) {
      sent.push({ namespace, ...data });
      if (namespace === NS.receiver) {
        if (held && data.type === "GET_STATUS") await held;
        return { status: { volume: { controlType, level: 0.4, muted: false }, applications: [{ appId: "0E81A85C", transportId: "web-1", sessionId: "s" }] } };
      }
      if (data.type === "SET_VOLUME") stream = data.volume;
      return { status: [{ mediaSessionId: 1, playerState: "PLAYING", currentTime: 0, volume: stream }] };
    },
  };
  const cast = createGoogleCast({ open: async () => connection });
  cast.add({ id: "tv", name: "TV", host: "192.168.1.9", port: 8009 });
  const volumes = (namespace) => sent.filter((m) => m.namespace === namespace && m.type === "SET_VOLUME").map((m) => m.volume.level);
  const hold = () => {
    let release;
    held = new Promise((resolve) => (release = resolve));
    return () => {
      held = null;
      release();
    };
  };
  /** The device sends its status without being asked. */
  const push = (level) => {
    for (const heard of connection.listeners) heard(NS.receiver, { type: "RECEIVER_STATUS", requestId: 0, status: { volume: { controlType, level, muted: false } } });
  };
  return { cast, volumes, sent, hold, push };
}
const SONG = { url: "http://192.168.1.5/a.mp3", mime: "audio/mpeg", title: "Song" };

test("a device with a fixed volume gets the music stream's level, kept for the next song", async () => {
  const { cast, volumes } = standIn("fixed");
  await cast.limitVolume("tv", 0.2);
  await cast.load("tv", SONG);
  assert.equal((await cast.status("tv")).volume, 1);
  await cast.setVolume("tv", 0.3);
  await cast.load("tv", SONG);
  assert.deepEqual(volumes(NS.media), [0.3, 0.3]);
  assert.deepEqual(volumes(NS.receiver), [], "its own volume is left alone");
});

test("a device with an adjustable volume is limited and set by its own volume", async () => {
  const { cast, volumes } = standIn("master");
  await cast.limitVolume("tv", 0.2);
  await cast.load("tv", SONG);
  assert.equal((await cast.status("tv")).volume, 0.4);
  await cast.setVolume("tv", 0.3);
  assert.deepEqual(volumes(NS.receiver), [0.2, 0.3]);
  assert.deepEqual(volumes(NS.media), []);
});

test("changing a device's volume is one request, and a reading under way does not bring the old level back", async () => {
  const { cast, sent, hold } = standIn("master");
  await cast.load("tv", SONG);
  assert.equal((await cast.status("tv")).volume, 0.4);
  const release = hold();
  const reading = cast.status("tv");
  await new Promise((resolve) => setImmediate(resolve));
  const before = sent.length;
  // The change is answered first, then the older reading arrives.
  await cast.setVolume("tv", 0.1);
  assert.deepEqual(sent.slice(before).map((m) => m.type), ["SET_VOLUME"]);
  release();
  assert.equal((await reading).volume, 0.1);
});

test("a volume the device sends unasked counts, and an older reading under way does not replace it", async () => {
  const { cast, hold, push } = standIn("master");
  await cast.load("tv", SONG);
  await cast.status("tv");
  const release = hold();
  const reading = cast.status("tv");
  await new Promise((resolve) => setImmediate(resolve));
  push(0.7); // turned up with the device's own remote
  release();
  assert.equal((await reading).volume, 0.7);
});

test("a new cast to a fixed-volume device forgets the stream level of one that ended by itself", async () => {
  const { cast, volumes } = standIn("fixed");
  await cast.limitVolume("tv", 0.2);
  await cast.load("tv", SONG);
  await cast.setVolume("tv", 0.3);
  await cast.limitVolume("tv", 0.2); // the next cast
  await cast.load("tv", SONG);
  assert.deepEqual(volumes(NS.media), [0.3]);
});

test("Cast TLS certificate validator rejects missing or invalid certificates", () => {
  assert.throws(() => verifyCastPeerCertificate({ getPeerCertificate: () => ({}) }), /no TLS certificate/i);
  assert.throws(() => verifyCastPeerCertificate({ getPeerCertificate: () => ({ raw: Buffer.from([1, 2, 3]) }) }), /./);
});
