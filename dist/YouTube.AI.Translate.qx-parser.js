var $parser = $parser || {};

$parser.hashSchema = function () {
    var resource = (typeof $resource === "undefined" || !$resource) ? {} : $resource;
    var content = typeof resource.content === "string" ? resource.content : "";
    var sections = [];

    function _argMeta(name) {
        var meta = {
            ai_enabled: { label: "AI 翻译", description: "关闭后禁用重写规则，仅显示 YouTube 原文字幕" },
            base_url: { label: "API 地址", description: "OpenAI 兼容接口基础地址，使用官方 Gemini 时留空", placeholder: "https://api.openai.com/v1", keyboard: "url" },
            model: { label: "模型", description: "填写接口支持的模型名称", placeholder: "gpt-4o-mini" },
            api_key: { label: "API Key", description: "填写接口密钥，留空时回退读取持久化数据", placeholder: "sk-..." },
            target_language: { label: "目标语言", description: "在字幕菜单中选择自动翻译语言时以菜单为准" },
            secondary_language: { label: "同语言翻译目标", description: "视频本身已是目标语言时改翻为此语言" },
            Position: { label: "字幕顺序", description: "双语模式下原文与译文的上下位置" },
            ShowOnly: { label: "只显示译文", description: "开启后仅显示翻译结果，不显示原文" },
            background_translate: { label: "后台续翻", description: "长视频未翻完部分在播放期间继续翻译" },
            sentence_split: { label: "按句断句", description: "将自动字幕按完整句子重新分条" },
            strict_order: { label: "顺序防跳段", description: "仅显示从开头连续完成翻译的字幕" },
            max_wait_ms: { label: "前台超时", description: "首次等待翻译的最长毫秒数，范围 3000 至 30000", placeholder: "7000", keyboard: "numeric" },
            foreground_max_cues: { label: "首次最多条数", description: "范围 0 至 5000，填 0 表示不限制", placeholder: "500", keyboard: "numeric" },
            max_batch_items: { label: "每批条数", description: "范围 5 至 200，填 0 时按速度自动调整", placeholder: "30", keyboard: "numeric" },
            max_batch_chars: { label: "每批字符数", description: "范围 500 至 50000", placeholder: "3500", keyboard: "numeric" },
            concurrency: { label: "前台并发数", description: "同时发出的翻译请求数，范围 1 至 16", placeholder: "5", keyboard: "numeric" },
            custom_prompt: { label: "额外翻译要求", description: "自定义术语或风格偏好，勿填写密钥", placeholder: "如：人名保留英文" },
            LogLevel: { label: "日志等级", description: "排查问题时开启，不记录密钥和字幕全文" }
        };
        return meta[name] || { label: name };
    }

    var items = [];
    if (String(resource.type || "").toLowerCase() === "rewrite" && content) {
        content.split(/\r?\n/).forEach(function (line) {
            var declared = /^#!arg\s+(switch|text|select)\s+([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line.trim());
            if (!declared) {
                return;
            }
            var type = declared[1];
            var name = declared[2];
            var rest = declared[3].trim();
            var info = _argMeta(name);
            var item;
            if (type === "switch") {
                item = {
                    type: "switch",
                    key: "arg." + name,
                    label: info.label,
                    onValue: "true",
                    offValue: "false",
                    value: rest !== "false"
                };
            } else if (type === "select") {
                var options = rest.split("|").map(function (option) {
                    return option.trim();
                }).filter(Boolean);
                if (options.length < 2) {
                    return;
                }
                item = {
                    type: "select",
                    key: "arg." + name,
                    label: info.label,
                    value: options[0],
                    options: options.map(function (option) {
                        return { label: option, value: option };
                    })
                };
            } else {
                item = {
                    type: "text",
                    key: "arg." + name,
                    label: info.label,
                    value: rest,
                    placeholder: info.placeholder !== undefined ? info.placeholder : rest
                };
                if (info.keyboard) {
                    item.keyboard = info.keyboard;
                }
            }
            if (info.description) {
                item.description = info.description;
            }
            items.push(item);
        });
    }

    if (items.length !== 0) {
        sections.push({
            type: "group",
            title: "模块参数",
            items: items
        });
    }

    return {
        version: 2,
        sections: sections
    };
};

$parser.hashToUI = function (hash) {
    var resource = (typeof $resource === "undefined" || !$resource) ? {} : $resource;
    var rewrite = String(resource.type || "").toLowerCase() === "rewrite";
    var content = (rewrite && typeof resource.content === "string") ? resource.content : "";
    var schema = $parser.hashSchema();

    var known = {};
    schema.sections.forEach(function (group) {
        group.items.forEach(function (item) {
            known[item.key] = item;
        });
    });

    var given = {};
    var unknown = [];
    String(hash || "").split("&").forEach(function (pair) {
        if (!pair) {
            return;
        }
        var equalSign = pair.indexOf("=");
        var key = equalSign === -1 ? pair : pair.substring(0, equalSign);
        if (known[key] && !(key in given)) {
            try {
                given[key] = decodeURIComponent(equalSign === -1 ? "" : pair.substring(equalSign + 1));
            } catch (error) {
                unknown.push(pair);
            }
        } else {
            unknown.push(pair);
        }
    });

    var sections = [];
    var information = [];
    [["name", "名称"], ["desc", "说明"], ["author", "作者"], ["homepage", "主页"]].forEach(function (field) {
        var found = new RegExp("^#!" + field[0] + "\\s*=\\s*(.+)$", "m").exec(content);
        if (found) {
            information.push({
                type: "info",
                label: field[1],
                value: found[1].trim()
            });
        }
    });
    if (information.length !== 0) {
        sections.push({
            type: "group",
            title: "关于",
            items: information
        });
    }

    schema.sections.forEach(function (group) {
        var items = group.items.map(function (item) {
            var shown = JSON.parse(JSON.stringify(item));
            if (item.key in given) {
                if (item.type === "switch") {
                    shown.value = given[item.key] === item.onValue;
                } else if (item.type === "select") {
                    var offered = item.options.some(function (option) {
                        return option.value === given[item.key];
                    });
                    shown.value = offered ? given[item.key] : item.value;
                } else if (item.type === "tags") {
                    shown.value = given[item.key].split("+").filter(Boolean);
                } else {
                    shown.value = given[item.key];
                }
            }
            return shown;
        });
        sections.push({
            type: "group",
            title: group.title,
            description: group.description,
            items: items
        });
    });

    return {
        version: 2,
        sections: sections,
        unknown: unknown.join("&")
    };
};

$parser.uiToHash = function (values) {
    var input = (values && typeof values === "object") ? values : {};
    var schema = $parser.hashSchema();
    var known = {};
    schema.sections.forEach(function (group) {
        group.items.forEach(function (item) {
            known[item.key] = item;
        });
    });

    var parts = [];
    Object.keys(input).forEach(function (key) {
        var item = known[key];
        if (key === "__unknown" || !item) {
            return;
        }
        var value = input[key];
        if (item.type === "switch") {
            if (Boolean(value) !== item.value) {
                parts.push(key + "=" + (value ? item.onValue : item.offValue));
            }
        } else if (item.type === "tags") {
            var serializedTags = (value || []).map(function (tag) {
                return encodeURIComponent(String(tag));
            }).join("+");
            if (serializedTags) {
                parts.push(key + "=" + serializedTags);
            }
        } else if (String(value) !== String(item.value)) {
            parts.push(key + "=" + encodeURIComponent(String(value)));
        }
    });

    if (typeof input.__unknown === "string" && input.__unknown) {
        parts.push(input.__unknown);
    }

    return parts.join("&");
};

(function runParserMain() {
    var resource = (typeof $resource === "undefined" || !$resource) ? {} : $resource;
    var resourceType = String(resource.type || "").toLowerCase();
    var content = typeof resource.content === "string" ? resource.content : "";

    if (resourceType !== "rewrite") {
        $done({ content: content });
        return;
    }

    var given = {};
    var link = String(resource.link || "");
    var numberSign = link.indexOf("#");
    if (numberSign !== -1) {
        link.substring(numberSign + 1).split("&").forEach(function (pair) {
            var equalSign = pair.indexOf("=");
            if (equalSign > 0) {
                try {
                    given[pair.substring(0, equalSign)] = decodeURIComponent(pair.substring(equalSign + 1));
                } catch (error) {
                }
            }
        });
    }

    var integerRules = {
        max_wait_ms: { min: 3000, max: 30000 },
        foreground_max_cues: { min: 0, max: 5000 },
        max_batch_items: { min: 5, max: 200, allowZero: true },
        max_batch_chars: { min: 500, max: 50000 },
        concurrency: { min: 1, max: 16 }
    };

    var resolved = {};
    var explicit = {};
    var parsed = content;
    var hasTemplatePlaceholders = /\{\{\{[^}]*\}\}\}/.test(content);
    var errorMessage = "";

    $parser.hashSchema().sections.forEach(function (group) {
        group.items.forEach(function (item) {
            if (errorMessage || item.key.indexOf("arg.") !== 0) {
                return;
            }
            var name = item.key.substring(4);
            var text;
            var boolValue;
            if (item.type === "switch") {
                boolValue = (item.key in given) ? given[item.key] === item.onValue : item.value;
                text = boolValue ? "true" : "false";
                resolved[name] = text;
            } else if (item.type === "select") {
                var offered = item.options.some(function (option) {
                    return option.value === given[item.key];
                });
                text = offered ? given[item.key] : item.value;
                resolved[name] = text;
            } else {
                text = (item.key in given) ? given[item.key] : item.value;
                resolved[name] = text;
            }
            if (item.key in given) {
                explicit[name] = text;
            }

            if (/[\r\n\u0085\u2028\u2029]/.test(text)) {
                errorMessage = "参数 " + item.label + " 不能包含换行。";
                return;
            }
            if (!hasTemplatePlaceholders) {
                if (name === "base_url" && text !== "" && !/^https:\/\//i.test(text)) {
                    errorMessage = "API 地址必须使用 https:// 开头。";
                    return;
                }
                if (integerRules[name] && text !== "") {
                    var rule = integerRules[name];
                    if (!/^\d+$/.test(text)) {
                        errorMessage = "参数 " + item.label + " 必须是整数。";
                        return;
                    }
                    var num = Number(text);
                    var validZero = rule.allowZero && num === 0;
                    if (!validZero && (num < rule.min || num > rule.max)) {
                        errorMessage = "参数 " + item.label + " 需在 " + (rule.allowZero ? "0 或 " : "") + rule.min + " 至 " + rule.max + " 之间。";
                        return;
                    }
                }
            }

            if (hasTemplatePlaceholders) {
                var replacement = item.type === "switch" ? (boolValue ? "" : "#") : text;
                parsed = parsed.split("{{{" + name + "}}}").join(replacement);
            }
        });
    });

    if (errorMessage) {
        $done({ error: errorMessage });
        return;
    }

    if (hasTemplatePlaceholders) {
        var left = /\{\{\{[^}]*\}\}\}/.exec(parsed);
        if (left) {
            $done({ error: "未声明的参数占位符：" + left[0] });
            return;
        }
        $done({ content: parsed });
        return;
    }

    var resolvedKeys = Object.keys(resolved);
    if (resolvedKeys.length !== 0) {
        var aiEnabled = resolved.ai_enabled !== "false";
        var hashParts = [];
        Object.keys(explicit).forEach(function (name) {
            var value = explicit[name];
            if (value === "" || value === undefined || value === null) {
                return;
            }
            hashParts.push(encodeURIComponent(name) + "=" + encodeURIComponent(String(value)));
        });
        var scriptHash = hashParts.join("&");
        parsed = parsed.split(/\r?\n/).map(function (line) {
            var trimmed = line.trim();
            if (!trimmed || trimmed.charAt(0) === "#" || trimmed.charAt(0) === ";") {
                return line;
            }
            var match = /^(\S+\s+)(-?url)(\s+script-(?:request-header|response-body|request-body|response-header)\s+)(\S+)(.*)$/.exec(line);
            if (!match) {
                return line;
            }
            var rawScript = match[4];
            if (!/(?:^|\/)(?:dualsubs-ai|yt-ai)\.bundle\.js(?:#.*)?$/i.test(rawScript)) {
                return line;
            }
            var baseScript = rawScript.split("#")[0];
            var action = aiEnabled ? "url" : "-url";
            var nextScript = scriptHash ? baseScript + "#" + scriptHash : baseScript;
            return match[1] + action + match[3] + nextScript + match[5];
        }).join("\n");
    }

    $done({ content: parsed });
})();
