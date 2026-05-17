"use server";

import { revalidatePath } from "next/cache";
import { setSetting, getSetting } from "@/lib/db/queries";
import { encrypt, tryDecrypt } from "@/lib/crypto";
import { runAgent, getBaseUrl, getModel, getApiKey } from "@/lib/agents/client";

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const DEFAULT_MODEL = "sonnet[1m]";

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export async function saveApiKey(apiKey: string) {
  if (!apiKey) {
    return { ok: false, error: "请输入 API Key" };
  }
  // 第三方代理可能不用 sk-ant- 前缀，所以只做长度校验
  if (apiKey.length < 10) {
    return { ok: false, error: "API Key 太短" };
  }
  await setSetting("anthropic_api_key", encrypt(apiKey));
  revalidatePath("/settings");
  return { ok: true };
}

export async function clearApiKey() {
  await setSetting("anthropic_api_key", "");
  revalidatePath("/settings");
  return { ok: true };
}

export async function saveBaseUrl(baseUrl: string) {
  const trimmed = baseUrl.trim();
  if (trimmed && !/^https?:\/\//i.test(trimmed)) {
    return { ok: false, error: "Base URL 必须以 http(s):// 开头" };
  }
  await setSetting("anthropic_base_url", trimmed ? normalizeBaseUrl(trimmed) : "");
  revalidatePath("/settings");
  return { ok: true };
}

export async function getBaseUrlSetting(): Promise<string> {
  const stored = await getSetting("anthropic_base_url");
  return stored && stored.length > 0 ? stored : DEFAULT_BASE_URL;
}

export async function saveModel(model: string) {
  const trimmed = model.trim();
  if (trimmed && trimmed.length < 4) {
    return { ok: false, error: "模型 ID 太短" };
  }
  await setSetting("anthropic_model", trimmed);
  revalidatePath("/settings");
  return { ok: true };
}

export async function getModelSetting(): Promise<string> {
  const stored = await getSetting("anthropic_model");
  return stored && stored.length > 0 ? stored : DEFAULT_MODEL;
}

export async function testApiKey() {
  const apiKey = await getApiKey();
  if (!apiKey) return { ok: false, error: "未配置 API Key" };
  const baseUrl = (await getBaseUrl()) ?? DEFAULT_BASE_URL;
  const model = await getModel();
  const stripped = model.replace(/\[1m\]$/i, "");
  const want1m = stripped !== model;
  const useBearer = baseUrl !== DEFAULT_BASE_URL;
  const timeoutMs = 20_000;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    // 复用同一个 adapter：走 claude.exe 让它把所有 header（x-app / x-stainless-* /
    // anthropic-beta / User-Agent 等）按 CLI 规范拼好。maxTurns=1 禁止工具调用，
    // 一次 assistant 回复后就结束，相当于 ping。
    const result = await runAgent({
      prompt: "Respond with exactly: pong",
      allowWrite: false,
      maxTurns: 1,
      signal: abort.signal,
    });
    clearTimeout(timer);
    if (result.error) {
      return { ok: false, error: result.error };
    }
    return {
      ok: true,
      reply: result.finalText || "ok",
      baseUrl,
      model: stripped,
      oneMB: want1m,
      auth: useBearer ? "Bearer" : "x-api-key",
    };
  } catch (err) {
    clearTimeout(timer);
    if (abort.signal.aborted) {
      return {
        ok: false,
        error:
          "测试超时（20 秒）。请检查 Base URL 是否可达、网络代理设置，或更换可用的 Anthropic 兼容端点。",
      };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function hasApiKeyConfigured() {
  return (await getApiKey()) !== null;
}

export async function saveGithubPat(token: string) {
  if (!token) {
    await setSetting("github_pat", "");
  } else {
    await setSetting("github_pat", encrypt(token));
  }
  revalidatePath("/settings");
  return { ok: true };
}
