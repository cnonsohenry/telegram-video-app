import React, { useState, useEffect, useCallback } from "react";
import { Cpu } from "lucide-react";
import { APP_CONFIG } from "../config";
import { CF, cfStyles } from "./adminTheme";

const STORAGE_KEY = "nhm_admin_ai_audit_model";
const CHANGE_EVENT = "nhmAdminAiModelChanged";

export const DEFAULT_ADMIN_AI_MODELS = [
  { id: "auto", label: "Auto (Recommended)", provider: "Auto", group: "Recommended", note: "Claude Opus 5.5 + frontier fallback" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", provider: "OpenRouter", group: "Frontier Reasoning", note: "Deepest forensic & systems auditing" },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", provider: "OpenRouter", group: "Frontier Reasoning", note: "Fast, balanced analytical auditing" },
  { id: "openai/gpt-6.3-astra", label: "GPT-6.3 Astra", provider: "OpenRouter", group: "Frontier Reasoning", note: "OpenAI flagship deep analysis" },
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol", provider: "OpenRouter", group: "Frontier Reasoning", note: "Crisp, quantitative & skeptical" },
  { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon", provider: "OpenRouter", group: "Frontier Reasoning", note: "Complex multi-signal reasoning" },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon", provider: "OpenRouter", group: "Frontier Reasoning", note: "Fast mid-tier reasoning" },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", provider: "OpenRouter", group: "Frontier Reasoning", note: "High-speed analytical summary" },
  { id: "x-ai/grok-4.7", label: "Grok 4.7", provider: "OpenRouter", group: "Frontier Reasoning", note: "Direct citations & zero-filter audit" },
  { id: "deepseek/deepseek-v4-pro-0813", label: "DeepSeek V4 Pro", provider: "OpenRouter", group: "Frontier Reasoning", note: "High-value MoE reasoning" },
  { id: "groq/openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq)", provider: "Groq", group: "Ultra-Fast", note: "~2.5s instant audit inference" },
  { id: "groq/qwen/qwen3.8-27b", label: "Qwen 3.8 27B (Groq)", provider: "Groq", group: "Ultra-Fast", note: "~3s instant inference" },
];

let cachedModels = null;
let inflightModelsPromise = null;

async function loadAdminAiModels() {
  if (cachedModels) return cachedModels;
  if (inflightModelsPromise) return inflightModelsPromise;
  inflightModelsPromise = (async () => {
    try {
      const token = localStorage.getItem("auth_token") || localStorage.getItem("token") || "";
      if (!token) return DEFAULT_ADMIN_AI_MODELS;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-audit/models`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return DEFAULT_ADMIN_AI_MODELS;
      const json = await res.json();
      if (Array.isArray(json?.models) && json.models.length > 0) {
        cachedModels = json.models;
        return cachedModels;
      }
    } catch {
      // Fallback silently to bundled catalog
    } finally {
      inflightModelsPromise = null;
    }
    return DEFAULT_ADMIN_AI_MODELS;
  })();
  return inflightModelsPromise;
}

export function readStoredAdminAiModel() {
  try {
    return localStorage.getItem(STORAGE_KEY) || "auto";
  } catch {
    return "auto";
  }
}

export function useSelectedAdminAiModel() {
  const [selectedModel, setSelectedModelState] = useState(readStoredAdminAiModel);
  const [models, setModels] = useState(() => cachedModels || DEFAULT_ADMIN_AI_MODELS);

  useEffect(() => {
    let active = true;
    loadAdminAiModels().then((list) => {
      if (active && Array.isArray(list) && list.length > 0) {
        setModels(list);
      }
    });
    const onExternalChange = (ev) => {
      const next = ev?.detail;
      if (typeof next === "string" && next) {
        setSelectedModelState(next);
      }
    };
    window.addEventListener(CHANGE_EVENT, onExternalChange);
    return () => {
      active = false;
      window.removeEventListener(CHANGE_EVENT, onExternalChange);
    };
  }, []);

  const setSelectedModel = useCallback((nextModel) => {
    const clean = String(nextModel || "auto").trim() || "auto";
    setSelectedModelState(clean);
    try {
      localStorage.setItem(STORAGE_KEY, clean);
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: clean }));
  }, []);

  const selectedModelMeta = models.find((m) => m.id === selectedModel) || models[0] || DEFAULT_ADMIN_AI_MODELS[0];

  return { selectedModel, setSelectedModel, models, selectedModelMeta };
}

export function AdminAiModelSelect({
  value,
  onChange,
  models = DEFAULT_ADMIN_AI_MODELS,
  disabled = false,
  compact = false,
}) {
  const list = Array.isArray(models) && models.length > 0 ? models : DEFAULT_ADMIN_AI_MODELS;
  const activeMeta = list.find((m) => m.id === value) || list[0];
  const groups = [];
  const byGroup = new Map();
  for (const item of list) {
    const g = item.group || "Models";
    if (!byGroup.has(g)) {
      byGroup.set(g, []);
      groups.push(g);
    }
    byGroup.get(g).push(item);
  }

  return (
    <div
      style={{ position: "relative", display: "inline-flex", alignItems: "center" }}
      title={activeMeta ? `AI Model: ${activeMeta.label} — ${activeMeta.note || activeMeta.provider}` : "Select AI Model"}
    >
      <Cpu
        size={compact ? 11.5 : 12.5}
        color={value && value !== "auto" ? CF.accent : CF.textMuted}
        style={{ position: "absolute", left: "10px", pointerEvents: "none" }}
      />
      <select
        value={value || "auto"}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.value)}
        aria-label="Select AI Audit Model"
        style={{
          ...cfStyles.select,
          paddingLeft: "28px",
          paddingRight: compact ? "12px" : "14px",
          paddingTop: compact ? "5px" : "7px",
          paddingBottom: compact ? "5px" : "7px",
          fontSize: compact ? "11px" : "12px",
          borderColor: value && value !== "auto" ? CF.accentBorder : CF.borderSubtle,
          color: value && value !== "auto" ? CF.textPrimary : CF.textSecondary,
          maxWidth: compact ? "205px" : "235px",
          opacity: disabled ? 0.65 : 1,
        }}
      >
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {byGroup.get(g).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
