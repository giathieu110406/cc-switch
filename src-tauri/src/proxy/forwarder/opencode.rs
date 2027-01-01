//! Session ids for gateways that reject requests without one or rely on a
//! stable session header for prompt caching: OpenCode (`x-opencode-session`),
//! Command Code (`commandcode-session-id`), and Meo (`x-session-id`).

use super::*;

/// Whether the upstream belongs to the OpenCode gateway (`opencode.ai`).
///
/// That gateway (<https://opencode.ai/docs/go/>) expects clients to identify
/// themselves with a `User-Agent` and to carry a **stable per-conversation**
/// session id in `x-opencode-session`; a request without the session header is
/// rejected with `400 MissingSessionID`. Claude Code and Codex already send
/// headers the gateway recognises, Claude Desktop does not - the proxy fills
/// the gap (see the injection site in `forward`).
pub(super) fn is_opencode_upstream(upstream_host: Option<&str>) -> bool {
    host_is_in_domain(upstream_host, "opencode.ai")
}

/// Whether the upstream is Command Code's Provider API (`commandcode.ai`).
///
/// Since 2026-12-23 it answers GOAT / Pro / Max plan requests that carry no
/// session id with `400 session_id_required`
/// (<https://commandcode.ai/docs/provider>).
pub(super) fn is_command_code_upstream(upstream_host: Option<&str>) -> bool {
    host_is_in_domain(upstream_host, "commandcode.ai")
}

/// Whether the upstream belongs to Meo (`meoai.top`), which relies on a stable
/// `x-session-id` header for prompt cache routing.
pub(super) fn is_meoai_upstream(upstream_host: Option<&str>) -> bool {
    host_is_in_domain(upstream_host, "meoai.top")
}

/// Whether `authority` (with or without a port) is `domain` or a subdomain of it.
fn host_is_in_domain(authority: Option<&str>, domain: &str) -> bool {
    authority
        .map(|host| {
            let host = host.rsplit_once(':').map_or(host, |(h, _)| h);
            host.trim_matches(['[', ']']).to_ascii_lowercase()
        })
        .is_some_and(|host| {
            host.strip_suffix(domain)
                .is_some_and(|prefix| prefix.is_empty() || prefix.ends_with('.'))
        })
}

/// Derive a session id that stays **stable within one conversation**: a digest
/// of the system prompt plus the first user message.
///
/// The gateway uses the session id for upstream routing and prompt caching, so
/// it must not change between the turns of a conversation. Claude Desktop hands
/// CC Switch a fresh id on every request, which defeats that; hashing the
/// conversation prefix keeps the id stable while still separating conversations.
///
/// Antigravity's Gemini-native protocol carries the same prefix as
/// `systemInstruction` + `contents` instead of `system` + `messages`; support
/// both so Meo gets a stable header there too. When no stable prefix exists,
/// fall back to the client-provided `labels.cascade_id` (hashed before exposure).
pub(super) fn conversation_fingerprint(body: &Value) -> Option<String> {
    let mut hasher = Sha256::new();
    let mut fed = false;
    if let Some(system) = body.get("system") {
        hash_without_cache_control(&mut hasher, system);
        hasher.update([0x1f]);
        fed = true;
    } else if let Some(system) = body.get("systemInstruction") {
        hash_without_cache_control(&mut hasher, system);
        hasher.update([0x1f]);
        fed = true;
    }

    let first_user = body
        .get("messages")
        .and_then(Value::as_array)
        .and_then(|messages| {
            messages
                .iter()
                .find(|m| m.get("role").and_then(Value::as_str) == Some("user"))
        })
        .or_else(|| {
            body.get("contents")
                .and_then(Value::as_array)
                .and_then(|contents| {
                    contents.iter().find(|content| {
                        !matches!(
                            content.get("role").and_then(Value::as_str),
                            Some("model") | Some("assistant")
                        )
                    })
                })
        });
    if let Some(first_user) = first_user {
        hash_without_cache_control(&mut hasher, first_user);
        hasher.update([0x1f]);
        fed = true;
    }

    if !fed {
        if let Some(cascade_id) = body
            .pointer("/labels/cascade_id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|id| !id.is_empty())
        {
            hasher.update(b"cascade_id:");
            hasher.update(cascade_id.as_bytes());
            fed = true;
        }
    }

    if !fed {
        return None;
    }
    let digest = format!("{:x}", hasher.finalize());
    Some(format!("ccsw-{}", &digest[..32]))
}

/// Feed `value` into `hasher` without a `cache_control` key at any depth,
/// preserving object iteration order and the same serialized shape as
/// `without_cache_control(...).to_string()`.
fn hash_without_cache_control(hasher: &mut Sha256, value: &Value) {
    match value {
        Value::Object(map) => {
            hasher.update(b"{");
            let mut first = true;
            for (key, value) in map {
                if key.as_str() == "cache_control" {
                    continue;
                }
                if !first {
                    hasher.update(b",");
                }
                first = false;
                hasher.update(serde_json::to_string(key).unwrap_or_default().as_bytes());
                hasher.update(b":");
                hash_without_cache_control(hasher, value);
            }
            hasher.update(b"}");
        }
        Value::Array(items) => {
            hasher.update(b"[");
            let mut first = true;
            for item in items {
                if !first {
                    hasher.update(b",");
                }
                first = false;
                hash_without_cache_control(hasher, item);
            }
            hasher.update(b"]");
        }
        other => {
            hasher.update(serde_json::to_string(other).unwrap_or_default().as_bytes());
        }
    }
}

/// A stable session header the client already sends and the gateway recognises
/// natively (Claude Code, Codex). Checked before deriving an id of our own.
pub(super) fn native_session_header(headers: &http::HeaderMap) -> Option<&str> {
    first_non_blank_header(
        headers,
        &[
            "x-claude-code-session-id",
            "session-id",
            "session_id",
            "x-session-id",
        ],
    )
}

fn first_non_blank_header<'a>(headers: &'a http::HeaderMap, names: &[&str]) -> Option<&'a str> {
    names.iter().find_map(|name| {
        headers
            .get(*name)?
            .to_str()
            .ok()
            .map(str::trim)
            .filter(|value| !value.is_empty())
    })
}

/// Every header Command Code reads a session id from
/// (<https://commandcode.ai/docs/provider#headers-accepted>).
pub(super) const COMMAND_CODE_SESSION_HEADERS: &[&str] = &[
    "commandcode-session-id",
    "x-claude-code-session-id",
    "session-id",
    "session_id",
    "x-session-affinity",
    "x-deepseek-harness-session-id",
    "agent-session-id",
    "x-session-id",
];

/// Add `commandcode-session-id` when the finished outbound headers carry no
/// session id Command Code recognises. Claude Code and Codex send their own, so
/// their requests stay untouched. What still needs one is Claude Desktop's
/// availability probe, and Codex converted to Anthropic, whose session headers
/// are stripped on the way out.
pub(super) fn fill_command_code_session(outbound: &mut http::HeaderMap, session: Option<String>) {
    if first_non_blank_header(outbound, COMMAND_CODE_SESSION_HEADERS).is_some() {
        return;
    }
    if let Some(value) = session.and_then(|id| http::HeaderValue::from_str(&id).ok()) {
        outbound.insert("commandcode-session-id", value);
    }
}

/// Pin a stable `x-session-id` header for Meo when the outbound request does
/// not already include one.
pub(super) fn fill_meoai_session(outbound: &mut http::HeaderMap, session: Option<String>) {
    if first_non_blank_header(outbound, &["x-session-id"]).is_some() {
        return;
    }
    if let Some(value) = session
        .map(|id| id.trim().to_string())
        .filter(|id| !id.is_empty())
        .and_then(|id| http::HeaderValue::from_str(&id).ok())
    {
        outbound.insert("x-session-id", value);
    }
}

/// Pick the session id to send, most stable identity first: a native
/// session header the client already sends, the client-provided session id, the
/// conversation fingerprint, then the generated id.
pub(super) fn pick_gateway_session<'a>(
    native: Option<&'a str>,
    client_provided: Option<&'a str>,
    fingerprint: Option<&'a str>,
    generated: &'a str,
) -> Option<String> {
    [native, client_provided, fingerprint, Some(generated)]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|value| !value.is_empty())
        .map(str::to_string)
}
