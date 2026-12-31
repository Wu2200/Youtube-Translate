import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const scriptUrlIndex = args.indexOf("--script-url");
const defaultRemoteScriptUrl =
  "https://raw.githubusercontent.com/Wu2200/Youtube-Translate/main/dist/dualsubs-ai.bundle.js";
const remoteScriptUrl =
  scriptUrlIndex >= 0 ? args[scriptUrlIndex + 1] : defaultRemoteScriptUrl;

if (scriptUrlIndex >= 0 && !remoteScriptUrl) {
  throw new Error("--script-url requires an HTTPS URL");
}
if (remoteScriptUrl && !/^https:\/\//i.test(remoteScriptUrl)) {
  throw new Error("--script-url must use HTTPS");
}

const pkg = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
const core = await readFile(resolve(projectRoot, "src/yt-ai-core.js"), "utf8");
const loon = await readFile(resolve(projectRoot, "src/yt-ai-loon.js"), "utf8");
const pluginTemplate = await readFile(
  resolve(projectRoot, "template/YouTube.AI.Translate.plugin"),
  "utf8"
);

const banner = [
  `// YouTube AI bilingual subtitles for Loon / Quantumult X v${pkg.version}`,
  "// Translates the source timedtext response with AI; untranslated rows stay as source text.",
  "// Only intercepts /api/timedtext so it can run alongside YouTube ad-block plugins.",
  "// Never logs API keys or full subtitle payloads.",
  ""
].join("\n");
const bundle = `${banner}${core.trim()}\n\n${loon.trim()}\n`;
const sha256 = createHash("sha256").update(bundle).digest("hex");
const distDir = resolve(projectRoot, "dist");
await mkdir(distDir, { recursive: true });
await writeFile(resolve(distDir, "dualsubs-ai.bundle.js"), bundle);
await writeFile(resolve(distDir, "yt-ai.bundle.js"), bundle);

const localPlugin = pluginTemplate
  .replaceAll("{{SCRIPT_URL}}", "dualsubs-ai.bundle.js")
  .replace(/^#!version\s*=.*$/m, `#!version = ${pkg.version}`);
await writeFile(resolve(distDir, "DualSubs.AI.YouTube.local.plugin"), localPlugin);
await writeFile(resolve(distDir, "YouTube.AI.Translate.local.plugin"), localPlugin);

const remotePlugin = pluginTemplate
  .replaceAll("{{SCRIPT_URL}}", remoteScriptUrl)
  .replace(/^#!version\s*=.*$/m, `#!version = ${pkg.version}`);
await writeFile(resolve(distDir, "DualSubs.AI.YouTube.remote.plugin"), remotePlugin);
await writeFile(resolve(distDir, "YouTube.AI.Translate.remote.plugin"), remotePlugin);

const qxScriptParams = [
  "base_url={{{API地址}}}",
  "model={{{模型名称}}}",
  "api_key={{{API密钥}}}",
  "target_language={{{目标语言}}}",
  "secondary_language={{{同语言目标}}}",
  "Position={{{字幕顺序}}}",
  "ShowOnly={{{只显示译文}}}",
  "background_translate={{{后台续翻}}}",
  "sentence_split={{{按句断句}}}",
  "strict_order={{{顺序防跳段}}}",
  "max_wait_ms={{{前台超时}}}",
  "foreground_max_cues={{{首次最多条数}}}",
  "max_batch_items={{{每批条数}}}",
  "max_batch_chars={{{每批字符数}}}",
  "concurrency={{{前台并发数}}}",
  "custom_prompt={{{额外翻译要求}}}",
  "LogLevel={{{日志等级}}}"
].join("&");
const qxScriptUrl = `${remoteScriptUrl}#${qxScriptParams}`;

const qxRewrite = [
  `#!name=YouTube AI 字幕翻译 (Quantumult X) v${pkg.version}`,
  "#!desc=拦截 YouTube 字幕并使用 AI 翻译。适配 KOP-XIAO 资源解析器（build 991+/992+）图形化参数面板，也兼容「持久化数据」中的 yt_ai_config / yt_ai_url / yt_ai_model / yt_ai_key。",
  "#!author=Wu2200",
  "#!homepage=https://github.com/Wu2200/Youtube-Translate",
  "#!arg switch 启用AI翻译 = true",
  "#!arg url API地址 = ",
  "#!arg text 模型名称 = gemini-3.5-flash-lite",
  "#!arg text API密钥 = ",
  "#!arg select 目标语言 = 简体中文 | 繁體中文 | 日本語 | 한국어 | English",
  "#!arg select 同语言目标 = 简体中文 | English | 繁體中文 | 日本語 | 한국어",
  "#!arg select 字幕顺序 = 译文在上 | 原文在上",
  "#!arg select 只显示译文 = 开启 | 关闭",
  "#!arg select 后台续翻 = 开启 | 关闭",
  "#!arg select 按句断句 = 开启 | 关闭",
  "#!arg select 顺序防跳段 = 开启 | 关闭",
  "#!arg integer 前台超时 = 7000",
  "#!arg integer 首次最多条数 = 500",
  "#!arg integer 每批条数 = 30",
  "#!arg integer 每批字符数 = 3500",
  "#!arg integer 前台并发数 = 5",
  "#!arg text 额外翻译要求 = ",
  "#!arg select 日志等级 = OFF | INFO | DEBUG | WARN | ERROR",
  "",
  `{{{启用AI翻译}}}^https?:\\/\\/(www|m)\\.youtube\\.com\\/api\\/timedtext(\\?.+)?$ url script-request-header ${qxScriptUrl}`,
  `{{{启用AI翻译}}}^https?:\\/\\/(www|m)\\.youtube\\.com\\/api\\/timedtext(\\?.+)?$ url script-response-body ${qxScriptUrl}`,
  `{{{启用AI翻译}}}^https?:\\/\\/s\\.youtube\\.com\\/api\\/stats\\/(watchtime|qoe|playback)(\\?.*)?$ url script-request-header ${qxScriptUrl}`,
  "",
  "hostname = www.youtube.com, m.youtube.com, s.youtube.com",
  ""
].join("\n");
await writeFile(resolve(distDir, "YouTube.AI.Translate.qx.conf"), qxRewrite);

await writeFile(
  resolve(distDir, "manifest.json"),
  `${JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      bundle: "dualsubs-ai.bundle.js",
      sha256,
      upstream: {
        youtube: "v1.5.11",
        universalReference: "v1.7.5"
      },
      localPlugin: "DualSubs.AI.YouTube.local.plugin",
      remotePlugin: "DualSubs.AI.YouTube.remote.plugin",
      qxRewrite: "YouTube.AI.Translate.qx.conf",
      scriptUrl: remoteScriptUrl,
      compatibility: {
        bundle: "yt-ai.bundle.js",
        localPlugin: "YouTube.AI.Translate.local.plugin",
        remotePlugin: "YouTube.AI.Translate.remote.plugin"
      }
    },
    null,
    2
  )}\n`
);

console.log(`Built ${pkg.name} v${pkg.version}`);
console.log(`Bundle SHA-256: ${sha256}`);
