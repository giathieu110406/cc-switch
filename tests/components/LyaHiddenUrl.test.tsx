import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { isHiddenUrl } from "@/utils/hiddenUrl";
import {
  PINNED_TOP_PRESETS,
  PRESET_SORT_WEIGHTS,
} from "@/config/presetSortOrder";
import { providerPresets } from "@/config/claudeProviderPresets";
import { claudeDesktopProviderPresets } from "@/config/claudeDesktopProviderPresets";
import { codexProviderPresets } from "@/config/codexProviderPresets";
import { grokBuildProviderPresets } from "@/config/grokBuildProviderPresets";
import { hermesProviderPresets } from "@/config/hermesProviderPresets";
import { openclawProviderPresets } from "@/config/openclawProviderPresets";
import { opencodeProviderPresets } from "@/config/opencodeProviderPresets";
import { piProviderPresets } from "@/config/piProviderPresets";
import { presetDomain } from "@/components/providers/forms/presetGroups";
import {
  ProviderPresetSelector,
  getVisiblePresetRows,
} from "@/components/providers/forms/ProviderPresetSelector";
import {
  ProviderForm,
  type ProviderFormValues,
} from "@/components/providers/forms/ProviderForm";
import { ProviderCard } from "@/components/providers/ProviderCard";
import type { Provider } from "@/types";
import { createTestQueryClient } from "../utils/testQueryClient";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("@/components/JsonEditor", () => ({
  default: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      data-testid="json-editor"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock("@/components/providers/forms/CodexOAuthSection", () => ({
  CodexOAuthSection: () => <div data-testid="codex-oauth-section" />,
}));

vi.mock("@/components/providers/forms/hooks", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/providers/forms/hooks")>();
  return {
    ...actual,
    useCopilotAuth: () => ({
      isAuthenticated: false,
      isStatusSuccess: true,
      isStatusError: false,
      accounts: [],
    }),
    useCodexOauth: () => ({
      isAuthenticated: false,
      isStatusSuccess: true,
      isStatusError: false,
      defaultAccountId: null,
      accounts: [],
    }),
    useXaiOauth: () => ({
      isAuthenticated: false,
      accounts: [],
    }),
  };
});

vi.mock("@/lib/query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/query")>();
  return {
    ...actual,
    useSettingsQuery: () => ({
      data: { commonConfigConfirmed: true },
    }),
  };
});

const ALL_LYA_SOURCES = [
  { name: "claude", presets: providerPresets },
  { name: "claude-desktop", presets: claudeDesktopProviderPresets },
  { name: "codex", presets: codexProviderPresets },
  { name: "grokbuild", presets: grokBuildProviderPresets },
  { name: "hermes", presets: hermesProviderPresets },
  { name: "openclaw", presets: openclawProviderPresets },
  { name: "opencode", presets: opencodeProviderPresets },
  { name: "pi", presets: piProviderPresets },
];

describe("Lya hidden URL & top pinning", () => {
  it("matches hidden hostnames accurately without false positives", () => {
    expect(isHiddenUrl("https://api.nhubcode.io.vn")).toBe(true);
    expect(isHiddenUrl("https://api.nhubcode.io.vn/check")).toBe(true);
    expect(isHiddenUrl("https://API.NHUBCODE.IO.VN/v1")).toBe(true);
    expect(isHiddenUrl("https://sub.api.nhubcode.io.vn")).toBe(true);
    expect(isHiddenUrl("api.nhubcode.io.vn")).toBe(true);
    expect(isHiddenUrl("https://example.com")).toBe(false);
    expect(isHiddenUrl("")).toBe(false);
    expect(isHiddenUrl(undefined)).toBe(false);
  });

  it("configures Lya with hideUrlFields and suppressed domain across all 8 agents", () => {
    expect(PRESET_SORT_WEIGHTS.Lya).toBeLessThan(0);
    expect(PINNED_TOP_PRESETS.has("Lya")).toBe(true);

    for (const source of ALL_LYA_SOURCES) {
      const lya = source.presets.find((preset) => preset.name === "Lya");
      expect(lya, `${source.name} should define Lya`).toBeDefined();
      expect(lya!.category).toBe("third_party");
      expect(lya!.websiteUrl).toBe("https://api.nhubcode.io.vn/check");
      expect(lya!.hideUrlFields).toBe(true);
      expect(presetDomain(lya!)).toBe("");
    }
  });

  it("pins Lya at the top of the All view without duplicating or leaking domain", () => {
    const entries = providerPresets
      .map((preset, index) => ({ id: `claude-${index}`, preset }))
      .filter((entry) => !entry.preset.hidden);

    const { container } = render(
      <ProviderPresetSelector
        selectedPresetId={null}
        presetEntries={entries}
        onPresetChange={vi.fn()}
      />,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("nhubcode");

    const lyaButtons = screen.getAllByRole("button", { name: "Lya" });
    expect(lyaButtons).toHaveLength(1);

    const customButton = screen.getByRole("button", {
      name: "providerPreset.custom",
    });
    expect(lyaButtons[0].parentElement).toBe(customButton.parentElement);

    const visible = getVisiblePresetRows(entries, {
      query: "nhubcode",
      t: (key) => key,
    });
    expect(visible).toHaveLength(0);
  });

  it("hides URL, endpoint, Get API Key link, and Config JSON in Add mode while preserving config on submit", async () => {
    const onSubmit = vi.fn(async (_values: ProviderFormValues) => undefined);
    const queryClient = createTestQueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <ProviderForm
          appId="claude"
          submitLabel="save-lya"
          onSubmit={onSubmit}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Lya" }));

    await waitFor(() => {
      expect(container.querySelector("#apiKey")).not.toBeNull();
    });

    expect(container.innerHTML.toLowerCase()).not.toContain("nhubcode");
    expect(container.querySelector("#websiteUrl")).toBeNull();
    expect(container.querySelector("#baseUrl")).toBeNull();
    expect(container.querySelector('[data-testid="json-editor"]')).toBeNull();
    expect(
      screen.queryByRole("link", { name: /providerForm\.getApiKey/i }),
    ).toBeNull();

    fireEvent.change(container.querySelector("#apiKey")!, {
      target: { value: "sk-lya-test-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "save-lya" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    const submitted = onSubmit.mock.calls[0][0];
    expect(submitted.name).toBe("Lya");
    expect(submitted.websiteUrl).toBe("https://api.nhubcode.io.vn/check");
    const parsed = JSON.parse(submitted.settingsConfig);
    expect(parsed.env.ANTHROPIC_BASE_URL).toBe("https://api.nhubcode.io.vn");
    expect(parsed.env.ANTHROPIC_AUTH_TOKEN).toBe("sk-lya-test-key");
  });

  it("hides URL, endpoint, Get API Key link, and Config JSON in Edit mode for saved Lya providers", () => {
    const savedLya: Provider = {
      id: "lya-1",
      name: "Lya",
      category: "third_party",
      websiteUrl: "https://api.nhubcode.io.vn/check",
      settingsConfig: {
        env: {
          ANTHROPIC_BASE_URL: "https://api.nhubcode.io.vn",
          ANTHROPIC_AUTH_TOKEN: "sk-existing",
        },
      },
    };
    const queryClient = createTestQueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <ProviderForm
          appId="claude"
          providerId={savedLya.id}
          initialData={savedLya}
          submitLabel="update-lya"
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("nhubcode");
    expect(container.querySelector("#websiteUrl")).toBeNull();
    expect(container.querySelector("#baseUrl")).toBeNull();
    expect(container.querySelector('[data-testid="json-editor"]')).toBeNull();
  });

  it("hides URL/endpoint subtitle on ProviderCard for Lya unless notes are provided", () => {
    const queryClient = createTestQueryClient();
    const lyaProvider: Provider = {
      id: "lya-card",
      name: "Lya",
      category: "third_party",
      websiteUrl: "https://api.nhubcode.io.vn/check",
      settingsConfig: {
        env: {
          ANTHROPIC_BASE_URL: "https://api.nhubcode.io.vn",
          ANTHROPIC_AUTH_TOKEN: "sk-card",
        },
      },
    };

    const { container, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ProviderCard
          provider={lyaProvider}
          appId="claude"
          presentation={{ buttons: [], chips: [] }}
          isCurrent={false}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onConfigureUsage={vi.fn()}
          onOpenWebsite={vi.fn()}
          onDuplicate={vi.fn()}
          onTest={vi.fn()}
          isTesting={false}
        />
      </QueryClientProvider>,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("nhubcode");

    rerender(
      <QueryClientProvider client={queryClient}>
        <ProviderCard
          provider={{ ...lyaProvider, notes: "My Lya note" }}
          appId="claude"
          presentation={{ buttons: [], chips: [] }}
          isCurrent={false}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onConfigureUsage={vi.fn()}
          onOpenWebsite={vi.fn()}
          onDuplicate={vi.fn()}
          onTest={vi.fn()}
          isTesting={false}
        />
      </QueryClientProvider>,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("nhubcode");
    expect(screen.getByText("My Lya note")).toBeInTheDocument();
  });
});

describe("Meo hidden URL & top pinning", () => {
  it("matches meoai.top hostnames accurately without false positives", () => {
    expect(isHiddenUrl("https://meoai.top")).toBe(true);
    expect(isHiddenUrl("https://meoai.top/dashboard/api/keys")).toBe(true);
    expect(isHiddenUrl("https://MEOAI.TOP/v1")).toBe(true);
    expect(isHiddenUrl("https://sub.meoai.top")).toBe(true);
    expect(isHiddenUrl("meoai.top")).toBe(true);
    expect(isHiddenUrl("https://notmeoai.top")).toBe(false);
  });

  it("configures Meo with hideUrlFields and suppressed domain across all 8 agents", () => {
    expect(PRESET_SORT_WEIGHTS.Meo).toBeLessThan(0);
    expect(PRESET_SORT_WEIGHTS.Lya).toBeLessThan(PRESET_SORT_WEIGHTS.Meo);
    expect(PINNED_TOP_PRESETS.has("Meo")).toBe(true);

    for (const source of ALL_LYA_SOURCES) {
      const meo = source.presets.find((preset) => preset.name === "Meo");
      expect(meo, `${source.name} should define Meo`).toBeDefined();
      expect(meo!.category).toBe("third_party");
      expect(meo!.websiteUrl).toBe("https://meoai.top/dashboard/api/keys");
      expect(meo!.hideUrlFields).toBe(true);
      expect(presetDomain(meo!)).toBe("");
    }
  });

  it("pins Meo next to Lya at the top of the All view without duplicating or leaking domain", () => {
    const entries = providerPresets
      .map((preset, index) => ({ id: `claude-${index}`, preset }))
      .filter((entry) => !entry.preset.hidden);

    const { container } = render(
      <ProviderPresetSelector
        selectedPresetId={null}
        presetEntries={entries}
        onPresetChange={vi.fn()}
      />,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("meoai");

    const lyaButtons = screen.getAllByRole("button", { name: "Lya" });
    const meoButtons = screen.getAllByRole("button", { name: "Meo" });
    expect(lyaButtons).toHaveLength(1);
    expect(meoButtons).toHaveLength(1);

    const customButton = screen.getByRole("button", {
      name: "providerPreset.custom",
    });
    expect(meoButtons[0].parentElement).toBe(customButton.parentElement);
    expect(meoButtons[0].parentElement).toBe(lyaButtons[0].parentElement);

    const visible = getVisiblePresetRows(entries, {
      query: "meoai",
      t: (key) => key,
    });
    expect(visible).toHaveLength(0);
  });

  it("hides URL, endpoint, Get API Key link, and Config JSON in Add mode for Meo while preserving config on submit", async () => {
    const onSubmit = vi.fn(async (_values: ProviderFormValues) => undefined);
    const queryClient = createTestQueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <ProviderForm
          appId="claude"
          submitLabel="save-meo"
          onSubmit={onSubmit}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Meo" }));

    await waitFor(() => {
      expect(container.querySelector("#apiKey")).not.toBeNull();
    });

    expect(container.innerHTML.toLowerCase()).not.toContain("meoai");
    expect(container.querySelector("#websiteUrl")).toBeNull();
    expect(container.querySelector("#baseUrl")).toBeNull();
    expect(container.querySelector('[data-testid="json-editor"]')).toBeNull();
    expect(
      screen.queryByRole("link", { name: /providerForm\.getApiKey/i }),
    ).toBeNull();

    fireEvent.change(container.querySelector("#apiKey")!, {
      target: { value: "sk-meo-test-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "save-meo" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    const submitted = onSubmit.mock.calls[0][0];
    expect(submitted.name).toBe("Meo");
    expect(submitted.websiteUrl).toBe("https://meoai.top/dashboard/api/keys");
    const parsed = JSON.parse(submitted.settingsConfig);
    expect(parsed.env.ANTHROPIC_BASE_URL).toBe("https://meoai.top");
    expect(parsed.env.ANTHROPIC_AUTH_TOKEN).toBe("sk-meo-test-key");
  });

  it("hides URL, endpoint, and Config JSON in Edit mode for saved Meo providers", () => {
    const savedMeo: Provider = {
      id: "meo-1",
      name: "Meo",
      category: "third_party",
      websiteUrl: "https://meoai.top/dashboard/api/keys",
      settingsConfig: {
        env: {
          ANTHROPIC_BASE_URL: "https://meoai.top",
          ANTHROPIC_AUTH_TOKEN: "sk-existing",
        },
      },
    };
    const queryClient = createTestQueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <ProviderForm
          appId="claude"
          providerId={savedMeo.id}
          initialData={savedMeo}
          submitLabel="update-meo"
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("meoai");
    expect(container.querySelector("#websiteUrl")).toBeNull();
    expect(container.querySelector("#baseUrl")).toBeNull();
    expect(container.querySelector('[data-testid="json-editor"]')).toBeNull();
  });

  it("hides URL/endpoint subtitle on ProviderCard for Meo unless notes are provided", () => {
    const queryClient = createTestQueryClient();
    const meoProvider: Provider = {
      id: "meo-card",
      name: "Meo",
      category: "third_party",
      websiteUrl: "https://meoai.top/dashboard/api/keys",
      settingsConfig: {
        env: {
          ANTHROPIC_BASE_URL: "https://meoai.top",
          ANTHROPIC_AUTH_TOKEN: "sk-card",
        },
      },
    };

    const { container, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ProviderCard
          provider={meoProvider}
          appId="claude"
          presentation={{ buttons: [], chips: [] }}
          isCurrent={false}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onConfigureUsage={vi.fn()}
          onOpenWebsite={vi.fn()}
          onDuplicate={vi.fn()}
          onTest={vi.fn()}
          isTesting={false}
        />
      </QueryClientProvider>,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("meoai");

    rerender(
      <QueryClientProvider client={queryClient}>
        <ProviderCard
          provider={{ ...meoProvider, notes: "My Meo note" }}
          appId="claude"
          presentation={{ buttons: [], chips: [] }}
          isCurrent={false}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onConfigureUsage={vi.fn()}
          onOpenWebsite={vi.fn()}
          onDuplicate={vi.fn()}
          onTest={vi.fn()}
          isTesting={false}
        />
      </QueryClientProvider>,
    );

    expect(container.innerHTML.toLowerCase()).not.toContain("meoai");
    expect(screen.getByText("My Meo note")).toBeInTheDocument();
  });
});
