import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { App } from "./App";
import type { Datenbestand } from "./domain/model";
import { createRunde } from "./domain/runden";
import { LocalDatenbestand } from "./storage/datenbestand";
import { isPending } from "./sync/pending";
import { saveSyncSettings } from "./sync/settings";
import { triggerSyncIfNeeded } from "./sync/sync";

vi.mock("./pwa/refresh", () => ({
  refreshPwa: vi.fn(() => Promise.resolve())
}));

vi.mock("./sync/sync", async (importOriginal) => {
  const original = await importOriginal<typeof import("./sync/sync")>();
  return { ...original, triggerSyncIfNeeded: vi.fn() };
});

const triggerSyncMock = vi.mocked(triggerSyncIfNeeded);

function enableSync() {
  saveSyncSettings({
    enabled: true,
    workerUrl: "https://worker.test",
    writeToken: "w",
    readToken: "r",
    liveToken: "",
    password: "pw",
    rememberPassword: true,
    intervalMinutes: 5
  });
}

// Simuliert einen laufenden Sync: Der Sync merkt sich den Stand beim Start und
// liefert ihn (als "Ergebnis") erst zurueck, wenn der Test es erlaubt.
function holdSync(): { finish: () => Promise<void> } {
  let resolveSync: (value: Datenbestand | null) => void = () => {};
  triggerSyncMock.mockImplementationOnce((backupJson: string) => {
    const snapshot = JSON.parse(backupJson) as Datenbestand;
    return new Promise((resolve) => {
      resolveSync = () => resolve(snapshot);
    });
  });
  return {
    finish: async () => {
      await act(async () => {
        resolveSync(null);
        await Promise.resolve();
      });
    }
  };
}

describe("Cloud-Sync waehrend lokaler Aenderungen", () => {
  beforeEach(() => {
    localStorage.clear();
    triggerSyncMock.mockReset();
    triggerSyncMock.mockResolvedValue(null);
  });

  it("behaelt einen Bezahlt-Haken, der waehrend eines laufenden Syncs gesetzt wurde", async () => {
    const user = userEvent.setup();
    const runde = createRunde({ id: "r1", rundenzeit: "2026-12-12T10:00", schiessleiter: "Max Leiter", schuetzenNamen: ["Bernd"] });
    new LocalDatenbestand().replaceSynced({ runden: [runde] });
    enableSync();
    const sync = holdSync();

    render(<App />);
    await waitFor(() => expect(triggerSyncMock).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", { name: /^bezahlen$/i }));
    await user.click(screen.getByRole("checkbox", { name: /bernd bezahlt/i }));
    expect(screen.getByRole("checkbox", { name: /bernd bezahlt/i })).toBeChecked();

    await sync.finish();

    expect(screen.getByRole("checkbox", { name: /bernd bezahlt/i })).toBeChecked();
    expect(new LocalDatenbestand().get("r1")?.rotte[0].zahlungsstatus).toBe(true);
    expect(isPending()).toBe(true);
  });

  it("zaehlt einen waehrend eines laufenden Syncs entfernten Schuetzen nicht mehr", async () => {
    const user = userEvent.setup();
    const runde = createRunde({ id: "r1", rundenzeit: "2026-12-12T10:00", schiessleiter: "Max Leiter", schuetzenNamen: ["Anna", "Bernd"] });
    new LocalDatenbestand().replaceSynced({ runden: [runde] });
    enableSync();
    const sync = holdSync();

    render(<App />);
    await waitFor(() => expect(triggerSyncMock).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", { name: /anna/i }));
    await user.click(screen.getAllByRole("button", { name: /^entfernen$/i })[1]);
    await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));

    await sync.finish();

    expect(new LocalDatenbestand().get("r1")?.rotte.map((schuetze) => schuetze.name)).toEqual(["Anna"]);
    await user.click(screen.getByRole("button", { name: /^bezahlen$/i }));
    expect(screen.queryByRole("checkbox", { name: /bernd bezahlt/i })).not.toBeInTheDocument();
  });

  it("behaelt Treffer, die waehrend eines laufenden Syncs erfasst wurden", async () => {
    const user = userEvent.setup();
    const runde = createRunde({ id: "r1", rundenzeit: "2026-12-12T10:00", schiessleiter: "Max Leiter", schuetzenNamen: ["Anna", "Bernd"] });
    new LocalDatenbestand().replaceSynced({ runden: [runde] });
    enableSync();
    const sync = holdSync();

    render(<App />);
    await waitFor(() => expect(triggerSyncMock).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", { name: /anna/i }));
    await user.click(screen.getByRole("button", { name: /runde starten/i }));
    await user.click(screen.getByRole("button", { name: /^ok$/i }));
    await user.click(screen.getByRole("button", { name: /^treffer$/i }));
    await user.click(screen.getByRole("button", { name: /^gefehlt$/i }));

    await sync.finish();

    const gespeichert = new LocalDatenbestand().get("r1");
    expect(gespeichert?.rotte[0].tauben[0].status).toBe("getroffen");
    expect(gespeichert?.rotte[1].tauben[0].status).toBe("verfehlt");
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("button", { name: /taube 1 treffer entfernen/i })).toBeInTheDocument();
  });

  it("speichert beim Bezahlen nur Runden, in denen sich etwas geaendert hat", async () => {
    const user = userEvent.setup();
    const heute = createRunde({ id: "heute", rundenzeit: "2026-12-12T10:00", schiessleiter: "Max Leiter", schuetzenNamen: ["Bernd"] });
    const heuteOhneBernd = createRunde({ id: "heute-2", rundenzeit: "2026-12-12T11:00", schiessleiter: "Max Leiter", schuetzenNamen: ["Anna"] });
    const gestern = createRunde({ id: "gestern", rundenzeit: "2026-12-11T10:00", schiessleiter: "Max Leiter", schuetzenNamen: ["Bernd"] });
    const alt = { zuletztBearbeitet: "2026-12-11T09:00:00+01:00" };
    new LocalDatenbestand().replaceSynced({
      runden: [
        { ...heute, ...alt },
        { ...heuteOhneBernd, ...alt },
        { ...gestern, ...alt }
      ]
    });

    render(<App />);
    await user.click(screen.getByRole("button", { name: /^bezahlen$/i }));
    await user.click(screen.getByRole("checkbox", { name: /bernd bezahlt/i }));

    const store = new LocalDatenbestand();
    expect(store.get("heute")?.zuletztBearbeitet).not.toBe(alt.zuletztBearbeitet);
    expect(store.get("heute-2")?.zuletztBearbeitet).toBe(alt.zuletztBearbeitet);
    expect(store.get("gestern")?.zuletztBearbeitet).toBe(alt.zuletztBearbeitet);
  });
});
