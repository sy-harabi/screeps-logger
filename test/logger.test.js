const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const vm = require("node:vm")

const source = fs.readFileSync(path.join(__dirname, "../screeps-logger.js"), "utf8")

function fixture(shard = "shard0", hasUnsafe = true) {
  const html = []
  const plain = []
  const notifications = []
  const context = {
    module: { exports: {} },
    Object, // Match the prototype of the plain data objects passed in by these tests.
    console: { log: (line) => plain.push(line) },
    Game: { time: 123, shard: { name: shard }, notify: (line) => notifications.push(line) },
  }
  if (hasUnsafe) context.console.logUnsafe = (line) => html.push(line)
  context.global = context
  vm.runInNewContext(source, context)
  return { ...context.module.exports, html, plain, notifications }
}

test("player names are text while colors, room links and replay links stay intact", () => {
  const { Logger, LOG_CAT, html } = fixture()
  const name = `<b>"A" & 'B'</b>`
  Logger.info(LOG_CAT.DEFENSE, "W1N2", "Hostile detected", { name })
  assert.ok(html[0].startsWith('<span style="color:#4DA3FF">'))
  assert.ok(html[0].includes("<a href='https://screeps.com/a/#!/history/shard0/%571%4E2?t=123'>123</a>"))
  assert.ok(html[0].includes('<a href="https://screeps.com/a/#!/room/shard0/%571%4E2" target="_blank">W1N2</a>'))
  assert.ok(html[0].endsWith("Hostile detected (name: &lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;)</span>"))
  assert.equal(Logger.getLogs()[0].d.name, name)
  Logger.printLogs()
  assert.equal(html[1], html[0])
})

test("messages, nested keys and game object strings are escaped once, including notifications", () => {
  const { Logger, LOG_CAT, html, notifications, formatValue } = fixture()
  const spawn = { toString: () => "<spawn>", pos: { toString: () => "A&B" } }
  Logger.context(LOG_CAT.SYSTEM, null, "<error> &lt;", { "<key>": [{ "<nested>": "<value>" }, spawn] })
  assert.equal(formatValue(spawn), "<spawn> A&B")
  assert.ok(html[0].startsWith('<span style="color:#888;font-style:italic">'))
  assert.ok(
    html[0].includes("&lt;error&gt; &amp;lt; (&lt;key&gt;: [{&lt;nested&gt;: &lt;value&gt;}, &lt;spawn&gt; A&amp;B])")
  )
  assert.equal(notifications[0], html[0])
})

test("invalid room, shard and tick inputs cannot create links", () => {
  const { getRoomLink, getReplayLink } = fixture("shardSeason")
  assert.match(getRoomLink("sim"), /season\/#!\/room\/shardSeason\/sim"/)
  assert.ok(getReplayLink("E3S4", 0).includes("/%453%534?t=0'>0</a>"))
  assert.equal(getRoomLink('W1N2"<b>'), "W1N2&quot;&lt;b&gt;")
  assert.equal(getReplayLink("W1N2'"), "123")
  assert.equal(getReplayLink("W1N2", "1'<b>"), "1&#39;&lt;b&gt;")
  assert.equal(getReplayLink("W1N2", -1), "-1")
  for (const shard of ["unknown", "constructor", 'bad"shard']) {
    const logger = fixture(shard)
    assert.equal(logger.getRoomLink("W1N2"), "W1N2")
    assert.equal(logger.getReplayLink("W1N2"), "123")
  }
})

test("private servers and clients without logUnsafe use the regular console", () => {
  for (const { Logger, LOG_CAT, plain, html } of [fixture("private"), fixture("shard0", false)]) {
    Logger.error(LOG_CAT.SYSTEM, null, "<error>")
    assert.equal(html.length, 0)
    assert.ok(plain[0].endsWith("&lt;error&gt;</span>"))
  }
  assert.match(fixture("private").getRoomLink("W1N2"), /private\.localhost/)
})

test("filtered logs never format data", () => {
  const { Logger, LOG_CAT, html } = fixture()
  const data = { value: { toString: () => assert.fail("formatted a disabled log") } }
  Logger.debug(LOG_CAT.SYSTEM, null, "ignored", data)
  Logger.enableCategory(LOG_CAT.CPU)
  Logger.info(LOG_CAT.SYSTEM, null, "ignored", data)
  assert.equal(html.length, 0)
  assert.equal(Logger.getLogs().length, 0)
})
