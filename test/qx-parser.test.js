const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
const ENVIRONMENT = { version: "iOS 18.0 v1.10.0-build991" };

function runParser(parserSource, resource) {
  const body =
    "var __result;\n" +
    "var $done = function (result) { __result = result; return result; };\n" +
    "var $notify = function () {};\n" +
    "var console = { log: function () {} };\n" +
    parserSource +
    "\nreturn { parser: (typeof $parser === 'object' ? $parser : null), result: __result };";
  return new Function("$resource", "$environment", "$parser", body)(resource, ENVIRONMENT, undefined);
}

function loadPanel(parserSource, resource) {
  const emptied = { link: resource.link, content: "", tag: resource.tag || "", info: "", type: resource.type || "" };
  const body =
    "var $done = function (result) { return result; };\n" +
    "var $notify = function () {};\n" +
    "var console = { log: function () {} };\n" +
    parserSource +
    "\nreturn $parser;";
  const whole = new Function("$resource", "$environment", "$parser", body)(emptied, ENVIRONMENT, {});

  let alone = "var $parser = {};\n";
  ["hashSchema", "hashToUI", "uiToHash"].forEach((name) => {
    const source = whole && typeof whole[name] === "function" ? whole[name].toString() : "";
    assert.equal(source.trim().indexOf("function"), 0, `$parser.${name} must be a regular function`);
    alone += `$parser.${name} = ${source};\n`;
  });
  alone += "return $parser;";

  const noop = () => {};
  return new Function("$resource", "$environment", "$notify", "console", "$done", alone)(
    { link: resource.link, content: resource.content || "", tag: resource.tag || "", info: "", type: resource.type || "" },
    ENVIRONMENT,
    noop,
    { log: noop },
    (result) => result
  );
}

async function loadFixtures() {
  const [parserSource, qxConf] = await Promise.all([
    readFile(path.join(projectRoot, "src/qx-resource-parser.js"), "utf8"),
    readFile(path.join(projectRoot, "dist/YouTube.AI.Translate.qx.conf"), "utf8")
  ]);
  return { parserSource, qxConf };
}

test("QX parser helper functions are standalone and expose v2 schema and info rows", async () => {
  const { parserSource, qxConf } = await loadFixtures();
  const resource = {
    link: "https://raw.githubusercontent.com/Wu2200/Youtube-Translate/main/dist/YouTube.AI.Translate.qx.conf",
    content: qxConf,
    tag: "YouTube AI",
    type: "rewrite"
  };

  const panel = loadPanel(parserSource, resource);
  const schema = panel.hashSchema();
  assert.equal(schema.version, 2);
  assert.equal(Array.isArray(schema.sections), true);
  assert.equal(schema.sections.length, 1);

  const keys = schema.sections[0].items.map((item) => item.key);
  assert.ok(keys.includes("arg.ai_enabled"));
  assert.ok(keys.includes("arg.base_url"));
  assert.ok(keys.includes("arg.model"));
  assert.ok(keys.includes("arg.api_key"));
  assert.ok(keys.includes("arg.ShowOnly"));
  assert.ok(keys.includes("arg.LogLevel"));

  const ui = panel.hashToUI("arg.base_url=https%3A%2F%2Fapi.example.com%2Fv1&arg.model=gpt-4o-mini&arg.ShowOnly=false&emoji=1");
  assert.equal(ui.version, 2);
  assert.equal(ui.unknown, "emoji=1");
  assert.equal(ui.sections[0].items.some((item) => item.type === "info"), true);

  const paramItems = ui.sections[1].items;
  const byKey = Object.fromEntries(paramItems.map((item) => [item.key, item]));
  assert.equal(byKey["arg.base_url"].value, "https://api.example.com/v1");
  assert.equal(byKey["arg.model"].value, "gpt-4o-mini");
  assert.equal(byKey["arg.ShowOnly"].value, false);
  assert.equal(byKey["arg.ai_enabled"].value, true);

  const serialized = panel.uiToHash({
    "arg.ai_enabled": true,
    "arg.base_url": "https://api.example.com/v1",
    "arg.model": "gpt-4o-mini",
    "arg.ShowOnly": false,
    "arg.custom_prompt": "a, b\nc",
    __unknown: "emoji=1"
  });
  assert.equal(/[, \r\n]/.test(serialized), false);
  assert.match(serialized, /arg\.base_url=https%3A%2F%2Fapi\.example\.com%2Fv1/);
  assert.match(serialized, /arg\.ShowOnly=false/);
  assert.match(serialized, /arg\.custom_prompt=a%2C%20b%0Ac/);
  assert.match(serialized, /emoji=1$/);
  assert.doesNotMatch(serialized, /arg\.ai_enabled=/);
});

test("QX parser main flow injects script hash params, disables rules with -url, and validates values", async () => {
  const { parserSource, qxConf } = await loadFixtures();
  const enabled = runParser(parserSource, {
    link: "https://example.com/qx.conf#arg.base_url=https%3A%2F%2Fproxy.example.com%2Fv1&arg.model=gpt-4o-mini&arg.api_key=sk-123&arg.ShowOnly=false&arg.max_wait_ms=6500",
    content: qxConf,
    tag: "YT",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.equal(enabled.error, undefined);
  const scriptLines = enabled.content.split(/\r?\n/).filter((line) => line.includes("dualsubs-ai.bundle.js"));
  assert.equal(scriptLines.length, 3);
  for (const line of scriptLines) {
    assert.match(line, /\surl\s+script-/);
    assert.match(line, /dualsubs-ai\.bundle\.js#/);
    assert.match(line, /base_url=https%3A%2F%2Fproxy\.example\.com%2Fv1/);
    assert.match(line, /model=gpt-4o-mini/);
    assert.match(line, /api_key=sk-123/);
    assert.match(line, /ShowOnly=false/);
    assert.match(line, /max_wait_ms=6500/);
    assert.doesNotMatch(line, /concurrency=/);
  }

  const unchanged = runParser(parserSource, {
    link: "https://example.com/qx.conf",
    content: qxConf,
    tag: "YT",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.equal(unchanged.error, undefined);
  for (const line of unchanged.content.split(/\r?\n/).filter((l) => l.includes("dualsubs-ai.bundle.js"))) {
    assert.doesNotMatch(line, /dualsubs-ai\.bundle\.js#/);
  }

  const disabled = runParser(parserSource, {
    link: "https://example.com/qx.conf#arg.ai_enabled=false",
    content: qxConf,
    tag: "YT",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.equal(disabled.error, undefined);
  const disabledLines = disabled.content.split(/\r?\n/).filter((line) => line.includes("dualsubs-ai.bundle.js"));
  assert.equal(disabledLines.length, 3);
  for (const line of disabledLines) {
    assert.match(line, /\s-url\s+script-/);
  }

  const badUrl = runParser(parserSource, {
    link: "https://example.com/qx.conf#arg.base_url=http%3A%2F%2Finsecure.example%2Fv1",
    content: qxConf,
    tag: "YT",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.match(badUrl.error, /https:\/\//);

  const badWait = runParser(parserSource, {
    link: "https://example.com/qx.conf#arg.max_wait_ms=1000",
    content: qxConf,
    tag: "YT",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.match(badWait.error, /3000 至 30000/);

  const badLine = runParser(parserSource, {
    link: "https://example.com/qx.conf#arg.custom_prompt=a%0Ab",
    content: qxConf,
    tag: "YT",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.match(badLine.error, /换行/);

  const passthrough = runParser(parserSource, {
    link: "https://example.com/list.txt",
    content: "DOMAIN,example.com,PROXY",
    tag: "List",
    info: "",
    type: "filter",
    user_agent: ""
  }).result;
  assert.equal(passthrough.content, "DOMAIN,example.com,PROXY");
});

test("QX parser also supports {{{name}}} placeholder rewrite templates", async () => {
  const { parserSource } = await loadFixtures();
  const moduleText = [
    "#!name=Example",
    "#!arg switch Tracking = true",
    "#!arg text Host = api.example.com",
    "hostname = {{{Host}}}",
    "{{{Tracking}}}^https://{{{Host}}}/track url reject"
  ].join("\n");
  const parsed = runParser(parserSource, {
    link: "https://example.com/m.conf#arg.Tracking=false&arg.Host=cdn.example.com",
    content: moduleText,
    tag: "Example",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.match(parsed.content, /^hostname = cdn\.example\.com$/m);
  assert.match(parsed.content, /^#\^https:\/\/cdn\.example\.com\/track url reject$/m);
});
