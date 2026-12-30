import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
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
    readFile(resolve(projectRoot, "dist/kop-xiao-resource-parser.js"), "utf8"),
    readFile(resolve(projectRoot, "dist/YouTube.AI.Translate.qx.conf"), "utf8")
  ]);
  return { parserSource, qxConf };
}

test("patched KOP-XIAO panel exposes v2 #!arg alongside native params and keeps normal resources v1", async () => {
  const { parserSource, qxConf } = await loadFixtures();
  const ytResource = {
    link: "https://raw.githubusercontent.com/Wu2200/Youtube-Translate/main/dist/YouTube.AI.Translate.qx.conf",
    content: qxConf,
    tag: "YouTube AI",
    type: "rewrite"
  };

  const ytPanel = loadPanel(parserSource, ytResource);
  const ytSchema = ytPanel.hashSchema();
  assert.equal(ytSchema.version, 2);
  assert.equal(ytSchema.sections[0].title, "模块参数");
  assert.ok(ytSchema.sections[0].items.some((item) => item.key === "arg.api_key"));
  assert.ok(ytSchema.sections.some((group) => group.items.some((item) => item.key === "inhn")));

  const emptyUi = ytPanel.hashToUI("");
  assert.equal(emptyUi.version, 2);
  assert.equal(emptyUi.sections[0].items.some((item) => item.type === "info"), true);
  assert.equal(emptyUi.sections[1].title, "模块参数");

  const mixedUi = ytPanel.hashToUI(
    "arg.base_url=https%3A%2F%2Fapi.example.com%2Fv1&arg.ShowOnly=false&arg.LogLevel=BAD&inhn=youtube&custom=1"
  );
  assert.equal(mixedUi.unknown, "custom=1");
  const flat = {};
  mixedUi.sections.forEach((group) => {
    group.items.forEach((item) => {
      if (item.key) flat[item.key] = item;
    });
  });
  assert.equal(flat["arg.base_url"].value, "https://api.example.com/v1");
  assert.equal(flat["arg.ShowOnly"].value, false);
  assert.equal(flat["arg.LogLevel"].value, "OFF");
  assert.deepEqual(flat.inhn.value, ["youtube"]);

  const serialized = ytPanel.uiToHash({
    "arg.ai_enabled": true,
    "arg.base_url": "https://api.example.com/v1",
    "arg.ShowOnly": false,
    "arg.custom_prompt": "a, b\nc",
    inhn: ["youtube"],
    __unknown: "custom=1"
  });
  assert.equal(/[, \r\n]/.test(serialized), false);
  assert.match(serialized, /arg\.base_url=https%3A%2F%2Fapi\.example\.com%2Fv1/);
  assert.match(serialized, /arg\.ShowOnly=false/);
  assert.match(serialized, /arg\.custom_prompt=a%2C%20b%0Ac/);
  assert.match(serialized, /inhn=youtube/);
  assert.match(serialized, /custom=1$/);
  assert.doesNotMatch(serialized, /arg\.ai_enabled=/);

  const plainPanel = loadPanel(parserSource, {
    link: "https://example.com/other.conf",
    content: "^https://example.com/ad url reject\nhostname = example.com",
    tag: "Other",
    type: "rewrite"
  });
  assert.equal(plainPanel.hashSchema().version, 1);
  assert.deepEqual(plainPanel.hashToUI(""), { version: 1, sections: [], unknown: "" });

  const serverPanel = loadPanel(parserSource, {
    link: "https://example.com/sub",
    content: "",
    tag: "Sub",
    type: "server"
  });
  assert.equal(serverPanel.hashSchema().version, 1);
});

test("patched KOP-XIAO main flow handles #!arg injection, -url disable, validation, and regular resources", async () => {
  const { parserSource, qxConf } = await loadFixtures();

  const enabled = runParser(parserSource, {
    link: "https://example.com/qx.conf#arg.base_url=https%3A%2F%2Fproxy.example.com%2Fv1&arg.model=gpt-4o-mini&arg.api_key=sk-123&arg.ShowOnly=false",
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
    assert.match(line, /base_url=https%3A%2F%2Fproxy\.example\.com%2Fv1/);
    assert.match(line, /model=gpt-4o-mini/);
    assert.match(line, /api_key=sk-123/);
    assert.match(line, /ShowOnly=false/);
    assert.doesNotMatch(line, /concurrency=/);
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

  const templateParsed = runParser(parserSource, {
    link: "https://example.com/m.conf#arg.Tracking=false&arg.Host=cdn.example.com",
    content: [
      "#!name=Example",
      "#!arg switch Tracking = true",
      "#!arg text Host = api.example.com",
      "hostname = {{{Host}}}",
      "^https://{{{Host}}}/ad url reject",
      "{{{Tracking}}}^https://{{{Host}}}/track url reject"
    ].join("\n"),
    tag: "Example",
    info: "",
    type: "rewrite",
    user_agent: ""
  }).result;
  assert.equal(templateParsed.error, undefined);
  assert.match(templateParsed.content, /hostname\s*=\s*cdn\.example\.com/);
  assert.match(templateParsed.content, /\^https:\/\/cdn\.example\.com\/ad\s+url\s+reject/);

  const filterResult = runParser(parserSource, {
    link: "https://example.com/rules.list",
    content: "DOMAIN-SUFFIX,example.com,PROXY",
    tag: "Rules",
    info: "",
    type: "filter",
    user_agent: ""
  }).result;
  assert.equal(filterResult.error, undefined);
  assert.match(filterResult.content, /host-suffix,\s*example\.com,\s*PROXY/i);

  const serverResult = runParser(parserSource, {
    link: "https://example.com/sub#emoji=1",
    content: "ss://YWVzLTEyOC1nY206cGFzc3dvcmQ=@1.2.3.4:443#US-Test",
    tag: "Sub",
    info: "",
    type: "server",
    user_agent: ""
  }).result;
  assert.equal(serverResult.error, undefined);
  const decodedServer = serverResult.content.includes("shadowsocks=")
    ? serverResult.content
    : Buffer.from(serverResult.content, "base64").toString("utf8");
  assert.match(decodedServer, /shadowsocks=1\.2\.3\.4:443/);
  assert.match(decodedServer, /🇺🇸/);
});
