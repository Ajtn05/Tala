import React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Cpu, Download, Mic, Palette, Sparkles, X } from "lucide-react";
import { easeMac } from "@/design/motion";
import { IconButton, ModalSheet } from "@/design/primitives";
import { useTalaStore, type SettingsTab } from "@/store/useTalaStore";
import { AppearanceTab } from "./AppearanceTab";
import { AudioTab } from "./AudioTab";
import { ImportsTab } from "./ImportsTab";
import { ModelsTab } from "./ModelsTab";
import { NotesTab } from "./NotesTab";

interface NavItem {
  id: SettingsTab;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: "appearance", label: "Appearance", title: "Appearance", icon: Palette },
  { id: "audio", label: "Audio & Shortcuts", title: "Audio & Shortcuts", icon: Mic },
  { id: "models", label: "Models", title: "Models & Recognition", icon: Cpu },
  { id: "notes", label: "AI Notes", title: "AI Notes", icon: Sparkles },
  { id: "imports", label: "Imports", title: "Media Imports", icon: Download },
];

export function SettingsSheet() {
  const settingsOpen = useTalaStore((s) => s.settingsOpen);
  const settingsTab = useTalaStore((s) => s.settingsTab);
  const openSettings = useTalaStore((s) => s.openSettings);
  const closeSettings = useTalaStore((s) => s.closeSettings);

  const activeItem =
    NAV_ITEMS.find((item) => item.id === settingsTab) ?? NAV_ITEMS[0];

  const renderPanel = () => {
    switch (settingsTab) {
      case "appearance":
        return <AppearanceTab />;
      case "audio":
        return <AudioTab />;
      case "models":
        return <ModelsTab />;
      case "notes":
        return <NotesTab />;
      case "imports":
        return <ImportsTab />;
    }
  };

  return (
    <ModalSheet
      open={settingsOpen}
      onClose={closeSettings}
      maxWidthClass="max-w-[760px]"
      ariaLabel="Settings"
    >
      <div className="flex h-[min(600px,84vh)] min-h-0">
        {/* Left sidebar */}
        <aside className="flex w-[164px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--surface-soft)] p-2.5">
          <nav
            className="flex flex-1 flex-col gap-0.5 pt-1"
            aria-label="Settings sections"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.id === settingsTab;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openSettings(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                      : "font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right content pane */}
        <section className="flex min-w-0 flex-1 flex-col bg-[var(--bg)]">
          <header className="flex shrink-0 items-center justify-between px-6 pt-5 pb-3.5">
            <h2 className="text-[18px] font-[680] tracking-[-0.02em] text-[var(--ink)]">
              {activeItem.title}
            </h2>
            <IconButton
              size="sm"
              tone="ghost"
              aria-label="Close settings"
              onClick={closeSettings}
            >
              <X className="h-4 w-4" />
            </IconButton>
          </header>

          <div className="flex-1 overflow-y-auto px-6 pb-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={settingsTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.14, ease: easeMac }}
              >
                {renderPanel()}
              </motion.div>
            </AnimatePresence>
          </div>
        </section>
      </div>
    </ModalSheet>
  );
}
