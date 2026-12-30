import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const UPSTREAM_URL =
  process.env.KOP_PARSER_URL ||
  "https://raw.githubusercontent.com/KOP-XIAO/QuantumultX/master/Scripts/resource-parser.js";

const response = await fetch(UPSTREAM_URL);
if (!response.ok) {
  throw new Error(`Failed to fetch upstream KOP-XIAO parser: HTTP ${response.status}`);
}
let source = await response.text();

function replaceUnique(input, target, replacement, label) {
  const first = input.indexOf(target);
  if (first === -1) {
    throw new Error(`Upstream anchor not found: ${label}`);
  }
  if (input.indexOf(target, first + target.length) !== -1) {
    throw new Error(`Upstream anchor is not unique: ${label}`);
  }
  return input.slice(0, first) + replacement + input.slice(first + target.length);
}

const schemaAnchor = [
  '  sections.push({ type: "group", title: "⚙️ 高级设置", items: conversion.concat(_userAgentItems()) });',
  "  return {version: 1, sections: sections};",
  "};"
].join("\n");

const schemaReplacement = [
  '  sections.push({ type: "group", title: "⚙️ 高级设置", items: conversion.concat(_userAgentItems()) });',
  '  var _argContent = typeof resource.content === "string" ? resource.content : "";',
  "  var _argItems = [];",
  "  var _argMetaMap = {",
  '    ai_enabled: { label: "AI 翻译", description: "关闭后禁用重写规则，仅显示 YouTube 原文字幕" },',
  '    base_url: { label: "API 地址", description: "OpenAI 兼容接口基础地址，使用官方 Gemini 时留空", placeholder: "https://api.openai.com/v1", keyboard: "url" },',
  '    model: { label: "模型", description: "填写接口支持的模型名称", placeholder: "gpt-4o-mini" },',
  '    api_key: { label: "API Key", description: "填写接口密钥，留空时回退读取持久化数据", placeholder: "sk-..." },',
  '    target_language: { label: "目标语言", description: "在字幕菜单中选择自动翻译语言时以菜单为准" },',
  '    secondary_language: { label: "同语言翻译目标", description: "视频本身已是目标语言时改翻为此语言" },',
  '    Position: { label: "字幕顺序", description: "双语模式下原文与译文的上下位置" },',
  '    ShowOnly: { label: "只显示译文", description: "开启后仅显示翻译结果，不显示原文" },',
  '    background_translate: { label: "后台续翻", description: "长视频未翻完部分在播放期间继续翻译" },',
  '    sentence_split: { label: "按句断句", description: "将自动字幕按完整句子重新分条" },',
  '    strict_order: { label: "顺序防跳段", description: "仅显示从开头连续完成翻译的字幕" },',
  '    max_wait_ms: { label: "前台超时", description: "首次等待翻译的最长毫秒数，范围 3000 至 30000", placeholder: "7000", keyboard: "numeric" },',
  '    foreground_max_cues: { label: "首次最多条数", description: "范围 0 至 5000，填 0 表示不限制", placeholder: "500", keyboard: "numeric" },',
  '    max_batch_items: { label: "每批条数", description: "范围 5 至 200，填 0 时按速度自动调整", placeholder: "30", keyboard: "numeric" },',
  '    max_batch_chars: { label: "每批字符数", description: "范围 500 至 50000", placeholder: "3500", keyboard: "numeric" },',
  '    concurrency: { label: "前台并发数", description: "同时发出的翻译请求数，范围 1 至 16", placeholder: "5", keyboard: "numeric" },',
  '    custom_prompt: { label: "额外翻译要求", description: "自定义术语或风格偏好，勿填写密钥", placeholder: "如：人名保留英文" },',
  '    LogLevel: { label: "日志等级", description: "排查问题时开启，不记录密钥和字幕全文" }',
  "  };",
  '  if (!isFilter && resourceType === "rewrite" && _argContent) {',
  "    _argContent.split(/\\r?\\n/).forEach(function (line) {",
  "      var declared = /^#!arg\\s+(switch|text|select)\\s+([A-Za-z0-9_-]+)\\s*=\\s*(.*)$/.exec(line.trim());",
  "      if (!declared) return;",
  "      var type = declared[1];",
  "      var name = declared[2];",
  "      var rest = declared[3].trim();",
  "      var info = _argMetaMap[name] || { label: name };",
  "      var item;",
  '      if (type === "switch") {',
  '        item = { type: "switch", key: "arg." + name, label: info.label, onValue: "true", offValue: "false", value: rest !== "false" };',
  '      } else if (type === "select") {',
  '        var opts = rest.split("|").map(function (o) { return o.trim(); }).filter(Boolean);',
  "        if (opts.length < 2) return;",
  '        item = { type: "select", key: "arg." + name, label: info.label, value: opts[0], options: opts.map(function (o) { return { label: o, value: o }; }) };',
  "      } else {",
  '        item = { type: "text", key: "arg." + name, label: info.label, value: rest, placeholder: info.placeholder !== undefined ? info.placeholder : rest };',
  "        if (info.keyboard) item.keyboard = info.keyboard;",
  "      }",
  "      if (info.description) item.description = info.description;",
  "      _argItems.push(item);",
  "    });",
  "  }",
  "  if (_argItems.length) {",
  '    sections.unshift({ type: "group", title: "模块参数", items: _argItems });',
  "  }",
  "  return {version: _argItems.length ? 2 : 1, sections: sections};",
  "};"
].join("\n");

const hashToUIStartAnchor = [
  "$parser.hashToUI = function (hash) {",
  '  if (!hash) return { version: 1, sections: [], unknown: "" };'
].join("\n");

const hashToUIStartReplacement = [
  "$parser.hashToUI = function (hash) {",
  '  var _res = typeof $resource === "undefined" || !$resource ? {} : $resource;',
  '  var _isRewrite = String(_res.type || "").toLowerCase() === "rewrite";',
  '  var _rawContent = _isRewrite && typeof _res.content === "string" ? _res.content : "";',
  '  hash = hash || "";'
].join("\n");

const hashToUIDecodeAnchor = [
  "    try {",
  '      values[k] = meta.type === "tags" ? raw.split("+").filter(Boolean).map(decodeURIComponent) :',
  "        decodedTextKeys.includes(k) ? decodeURIComponent(raw) : raw;",
  "    } catch (err) {"
].join("\n");

const hashToUIDecodeReplacement = [
  "    try {",
  '      values[k] = meta.type === "tags" ? raw.split("+").filter(Boolean).map(decodeURIComponent) :',
  '        (decodedTextKeys.includes(k) || k.indexOf("arg.") === 0) ? decodeURIComponent(raw) : raw;',
  "    } catch (err) {"
].join("\n");

const hashToUISectionsAnchor = [
  "  schema.sections.forEach(function (g) {",
  "    var items = [];",
  "    g.items.forEach(function (it) {",
  "      if (values[it.key] === undefined) return;",
  "",
  "      var clone = JSON.parse(JSON.stringify(it));",
  "      clone.value = values[it.key];"
].join("\n");

const hashToUISectionsReplacement = [
  '  var _hasArgItems = schema.sections.some(function (g) {',
  '    return g.items.some(function (it) { return it.key.indexOf("arg.") === 0; });',
  "  });",
  "  if (_hasArgItems && _rawContent) {",
  "    var _infoItems = [];",
  '    [["name", "名称"], ["desc", "说明"], ["author", "作者"], ["homepage", "主页"]].forEach(function (field) {',
  '      var found = new RegExp("^#!" + field[0] + "\\\\s*=\\\\s*(.+)$", "m").exec(_rawContent);',
  '      if (found) _infoItems.push({ type: "info", label: field[1], value: found[1].trim() });',
  "    });",
  '    if (_infoItems.length) sections.push({ type: "group", title: "关于", items: _infoItems });',
  "  }",
  "  schema.sections.forEach(function (g) {",
  "    var items = [];",
  "    g.items.forEach(function (it) {",
  '      var _isArg = it.key.indexOf("arg.") === 0;',
  "      if (values[it.key] === undefined && !_isArg) return;",
  "",
  "      var clone = JSON.parse(JSON.stringify(it));",
  "      clone.value = values[it.key] === undefined ? it.value : values[it.key];",
  '      if (it.type === "select" && _isArg && !clone.options.some(function (option) { return option.value === clone.value; })) {',
  "        clone.value = it.value;",
  "      }"
].join("\n");

const hashToUIReturnAnchor = [
  "  return {",
  "    version: 1,",
  "    sections: sections,",
  '    unknown: unknown.join("&")',
  "  };",
  "};"
].join("\n");

const hashToUIReturnReplacement = [
  '  if (!hash && sections.length === 0) return { version: 1, sections: [], unknown: "" };',
  "  return {",
  "    version: _hasArgItems ? 2 : 1,",
  "    sections: sections,",
  '    unknown: unknown.join("&")',
  "  };",
  "};"
].join("\n");

const uiToHashItemAnchor = [
  "    var meta = allItems[k];",
  "    var serialized;",
  "",
  '    if (meta && meta.type === "switch") {',
  "      serialized = v ? meta.onValue : meta.offValue;",
  '    } else if (meta && meta.type === "tags") {',
  '      serialized = v.filter(Boolean).map(encodeURIComponent).join("+");',
  "      if (!serialized) return;",
  "    } else {",
  "      serialized = String(v);",
  '      if (k === "policy" && !serialized.trim()) return;',
  '      if (serialized === "" && ["udp", "tfo", "aead", "user-agent"].includes(k)) return;',
  "      if (decodedTextKeys.includes(k)) serialized = encodeURIComponent(serialized);",
  "    }",
  "",
  "    // 复合字段按原语法处理，保留 + 和 @ 等分隔符。",
  '    parts.push(k + "=" + serialized.replace(/&/g, "%26"));'
].join("\n");

const uiToHashItemReplacement = [
  "    var meta = allItems[k];",
  '    if (meta && k.indexOf("arg.") === 0) {',
  '      if (meta.type === "switch") {',
  '        if (Boolean(v) !== meta.value) parts.push(k + "=" + (v ? meta.onValue : meta.offValue));',
  '      } else if (meta.type === "tags") {',
  '        var _argTags = (v || []).filter(Boolean).map(encodeURIComponent).join("+");',
  '        if (_argTags) parts.push(k + "=" + _argTags);',
  "      } else if (String(v) !== String(meta.value)) {",
  '        parts.push(k + "=" + encodeURIComponent(String(v)));',
  "      }",
  "      return;",
  "    }",
  "    var serialized;",
  "",
  '    if (meta && meta.type === "switch") {',
  "      serialized = v ? meta.onValue : meta.offValue;",
  '    } else if (meta && meta.type === "tags") {',
  '      serialized = v.filter(Boolean).map(encodeURIComponent).join("+");',
  "      if (!serialized) return;",
  "    } else {",
  "      serialized = String(v);",
  '      if (k === "policy" && !serialized.trim()) return;',
  '      if (serialized === "" && ["udp", "tfo", "aead", "user-agent"].includes(k)) return;',
  "      if (decodedTextKeys.includes(k)) serialized = encodeURIComponent(serialized);",
  "    }",
  "",
  "    // 复合字段按原语法处理，保留 + 和 @ 等分隔符。",
  '    parts.push(k + "=" + serialized.replace(/&/g, "%26"));'
].join("\n");

const parserEntryAnchor = [
  "  if (parameterError) {",
  "    if (nodeTarget) NotifyNodeResult(0, {failed: true, nextStep: parameterError})",
  '    else NotifyResource("❌ 资源参数无效", [parameterError])',
  "    return FailResource(parameterError)",
  "  }",
  "  try {"
].join("\n");

const parserHelperBlock = [
  "function __ApplyQXResourceArgs(rawContent, rawLink, existingParams) {",
  "  var given = {};",
  '  var linkText = String(rawLink || "");',
  '  var hashIdx = linkText.indexOf("#");',
  "  if (hashIdx !== -1) {",
  '    linkText.substring(hashIdx + 1).split("&").forEach(function (pair) {',
  '      var eqIdx = pair.indexOf("=");',
  "      if (eqIdx > 0) {",
  "        try {",
  "          given[pair.substring(0, eqIdx)] = decodeURIComponent(pair.substring(eqIdx + 1));",
  "        } catch (err) {}",
  "      }",
  "    });",
  "  }",
  "  var integerRules = {",
  "    max_wait_ms: { min: 3000, max: 30000 },",
  "    foreground_max_cues: { min: 0, max: 5000 },",
  "    max_batch_items: { min: 5, max: 200, allowZero: true },",
  "    max_batch_chars: { min: 500, max: 50000 },",
  "    concurrency: { min: 1, max: 16 }",
  "  };",
  "  var resolved = {};",
  "  var explicit = {};",
  "  var parsed = rawContent;",
  "  var hasTemplatePlaceholders = /\\{\\{\\{[^}]*\\}\\}\\}/.test(rawContent);",
  '  var errorMessage = "";',
  "  $parser.hashSchema().sections.forEach(function (group) {",
  "    group.items.forEach(function (item) {",
  '      if (errorMessage || item.key.indexOf("arg.") !== 0) return;',
  "      var name = item.key.substring(4);",
  "      var text;",
  "      var boolValue;",
  '      if (item.type === "switch") {',
  "        boolValue = (item.key in given) ? given[item.key] === item.onValue : item.value;",
  '        text = boolValue ? "true" : "false";',
  '      } else if (item.type === "select") {',
  "        var offered = item.options.some(function (option) { return option.value === given[item.key]; });",
  "        text = offered ? given[item.key] : item.value;",
  "      } else {",
  "        text = (item.key in given) ? given[item.key] : item.value;",
  "      }",
  "      resolved[name] = text;",
  "      if (item.key in given) explicit[name] = text;",
  "      if (/[\\r\\n\\u0085\\u2028\\u2029]/.test(text)) {",
  '        errorMessage = "参数 " + item.label + " 不能包含换行。";',
  "        return;",
  "      }",
  "      if (!hasTemplatePlaceholders) {",
  '        if (name === "base_url" && text !== "" && !/^https:\\/\\//i.test(text)) {',
  '          errorMessage = "API 地址必须使用 https:// 开头。";',
  "          return;",
  "        }",
  '        if (integerRules[name] && text !== "") {',
  "          var rule = integerRules[name];",
  "          if (!/^\\d+$/.test(text)) {",
  '            errorMessage = "参数 " + item.label + " 必须是整数。";',
  "            return;",
  "          }",
  "          var num = Number(text);",
  "          var validZero = rule.allowZero && num === 0;",
  "          if (!validZero && (num < rule.min || num > rule.max)) {",
  '            errorMessage = "参数 " + item.label + " 需在 " + (rule.allowZero ? "0 或 " : "") + rule.min + " 至 " + rule.max + " 之间。";',
  "            return;",
  "          }",
  "        }",
  "      }",
  "      if (hasTemplatePlaceholders) {",
  '        var replacement = item.type === "switch" ? (boolValue ? "" : "#") : text;',
  '        parsed = parsed.split("{{{" + name + "}}}").join(replacement);',
  "      }",
  "    });",
  "  });",
  "  if (errorMessage) return { error: errorMessage };",
  '  var hasParserOps = ["in", "out", "regex", "regout", "inhn", "outhn", "replace", "cdn", "dst", "hide", "type"].some(function (k) {',
  "    return existingParams && existingParams.has(k);",
  "  });",
  "  if (hasTemplatePlaceholders) {",
  "    var left = /\\{\\{\\{[^}]*\\}\\}\\}/.exec(parsed);",
  '    if (left) return { error: "未声明的参数占位符：" + left[0] };',
  "    return { content: parsed, direct: false };",
  "  }",
  '  var aiEnabled = resolved.ai_enabled !== "false";',
  "  var hashParts = [];",
  "  Object.keys(explicit).forEach(function (name) {",
  "    var value = explicit[name];",
  '    if (value === "" || value === undefined || value === null) return;',
  '    hashParts.push(encodeURIComponent(name) + "=" + encodeURIComponent(String(value)));',
  "  });",
  '  var scriptHash = hashParts.join("&");',
  "  var matched = false;",
  '  parsed = parsed.split(/\\r?\\n/).map(function (line) {',
  "    var trimmed = line.trim();",
  '    if (!trimmed || trimmed.charAt(0) === "#" || trimmed.charAt(0) === ";") return line;',
  "    var match = /^(\\S+\\s+)(-?url)(\\s+script-(?:request-header|response-body|request-body|response-header)\\s+)(\\S+)(.*)$/.exec(line);",
  "    if (!match) return line;",
  "    var rawScript = match[4];",
  "    if (!/(?:^|\\/)(?:dualsubs-ai|yt-ai)\\.bundle\\.js(?:#.*)?$/i.test(rawScript)) return line;",
  "    matched = true;",
  '    var baseScript = rawScript.split("#")[0];',
  '    var action = aiEnabled ? "url" : "-url";',
  '    var nextScript = scriptHash ? baseScript + "#" + scriptHash : baseScript;',
  "    return match[1] + action + match[3] + nextScript + match[5];",
  '  }).join("\\n");',
  "  return { content: parsed, direct: matched && !hasParserOps };",
  "}",
  ""
].join("\n");

const parserEntryReplacement = [
  "  if (parameterError) {",
  "    if (nodeTarget) NotifyNodeResult(0, {failed: true, nextStep: parameterError})",
  '    else NotifyResource("❌ 资源参数无效", [parameterError])',
  "    return FailResource(parameterError)",
  "  }",
  "  try {",
  '    if (typeQ === "rewrite" && content0 && /^#!arg\\s+(?:switch|text|select)\\s+/m.test(content0)) {',
  "      var __argApplied = __ApplyQXResourceArgs(content0, link0, resourceParams);",
  "      if (__argApplied.error) return FailResource(__argApplied.error);",
  "      if (__argApplied.direct) {",
  "        flag = 2;",
  "        return __argApplied.content;",
  "      }",
  "      content0 = __argApplied.content;",
  "    }"
].join("\n");

source = replaceUnique(source, schemaAnchor, schemaReplacement, "hashSchema return");
source = replaceUnique(source, hashToUIStartAnchor, hashToUIStartReplacement, "hashToUI start");
source = replaceUnique(source, hashToUIDecodeAnchor, hashToUIDecodeReplacement, "hashToUI decode");
source = replaceUnique(source, hashToUISectionsAnchor, hashToUISectionsReplacement, "hashToUI sections");
source = replaceUnique(source, hashToUIReturnAnchor, hashToUIReturnReplacement, "hashToUI return");
source = replaceUnique(source, uiToHashItemAnchor, uiToHashItemReplacement, "uiToHash item");
source = replaceUnique(source, parserEntryAnchor, parserEntryReplacement, "Parser entry");
source = replaceUnique(source, "function Parser() {", `${parserHelperBlock}\nfunction Parser() {`, "Parser helper");

const distDir = resolve(projectRoot, "dist");
await mkdir(distDir, { recursive: true });
const outPath = resolve(distDir, "kop-xiao-resource-parser.js");
await writeFile(outPath, source, "utf8");
console.log(`Built ${outPath} (${source.length} bytes)`);
