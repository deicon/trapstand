import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { App } from "./App";
import { createRunde } from "./domain/runden";
import { refreshPwa } from "./pwa/refresh";
import { LocalDatenbestand } from "./storage/datenbestand";

vi.mock("./pwa/refresh", () => ({
  refreshPwa: vi.fn(() => Promise.resolve())
}));

const AUFSICHT = "Max Leiter";

// Legt die Namen als Schuetzen und Schiessaufsicht an (zusaetzlich zu dem,
// was der Test bereits in localStorage geschrieben hat) und rendert die App.
function renderApp(aufsicht: string[] = [AUFSICHT]) {
  const store = new LocalDatenbestand();
  const bestand = store.export();
  const schuetzen = [...(bestand.schuetzen ?? [])];
  const schiessaufsicht = [...(bestand.schiessaufsicht ?? [])];
  for (const name of aufsicht) {
    let schuetze = schuetzen.find((entry) => entry.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (!schuetze) {
      schuetze = { id: `schuetze:${encodeURIComponent(name.toLocaleLowerCase())}`, name, gaststatus: false, zuletztVerwendet: "2000-01-01T00:00" };
      schuetzen.push(schuetze);
    }
    schiessaufsicht.push({ schuetzeId: schuetze.id, aktiv: true, geaendert: "2000-01-01T00:00" });
  }
  const raw = localStorage.getItem("trapstand:datenbestand");
  const hattePreise = raw !== null && (JSON.parse(raw) as { preise?: unknown }).preise !== undefined;
  const { preise, ...rest } = bestand;
  store.replaceSynced({ ...rest, ...(hattePreise ? { preise } : {}), schuetzen, schiessaufsicht });
  return render(<App />);
}

async function startRunde(user: ReturnType<typeof userEvent.setup>) {
  const schiessleiterInput = screen.queryByLabelText(/^schie(?:ß|ss)aufsicht/i);
  if (schiessleiterInput instanceof HTMLSelectElement && schiessleiterInput.value.trim().length === 0) {
    await user.selectOptions(schiessleiterInput, AUFSICHT);
  }

  await user.click(screen.getByRole("button", { name: /runde starten/i }));
  await user.click(screen.getByRole("button", { name: /^ok$/i }));
}

async function createBerndRunde(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /neue runde/i }));
  await user.selectOptions(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), AUFSICHT);
  await user.clear(screen.getByLabelText(/name schuetze 1/i));
  await user.type(screen.getByLabelText(/name schuetze 1/i), "Bernd");
  await startRunde(user);
  const berndRow = screen.getByRole("row", { name: /bernd/i });
  await user.click(within(berndRow).getByRole("button", { name: /taube 1 als treffer markieren/i }));
  await user.click(screen.getByRole("button", { name: /runde beenden/i }));
  await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));
}

describe("Trapstand app", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: undefined });
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: vi.fn(() => Promise.reject(new Error("Keine Settings"))) });
    localStorage.clear();
    vi.mocked(refreshPwa).mockClear();
  });

  it("creates a Runde, autosaves fields, records Taubenstatus and shows Ergebnis", async () => {
    const user = userEvent.setup();
    renderApp();

    expect(screen.getByRole("heading", { name: /trapstand, bad camberg/i })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /schützenverein bad camberg/i })).toHaveAttribute("src", "/trapstand/bad-camberg-logo.jpg");

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.selectOptions(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), AUFSICHT);
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("checkbox", { name: /anna ist gast/i }));
    await user.click(screen.getByRole("checkbox", { name: /anna hat bezahlt/i }));
    expect(screen.queryByRole("button", { name: /taube 1 als treffer markieren/i })).not.toBeInTheDocument();

    await startRunde(user);
    const table = screen.getByRole("table", { name: /rundenerfassung/i });
    const annaRow = screen.getByRole("row", { name: /anna/i });

    expect(within(table).getByRole("columnheader", { name: "1" })).toBeInTheDocument();
    expect(within(annaRow).getByRole("button", { name: /taube 1 als treffer markieren/i })).toHaveTextContent("-");

    await user.click(within(annaRow).getByRole("button", { name: /taube 1 als treffer markieren/i }));
    expect(within(annaRow).getByRole("button", { name: /taube 1 treffer entfernen/i })).toHaveTextContent("1");

    await user.click(within(annaRow).getByRole("button", { name: /taube 2 als treffer markieren/i }));
    expect(within(annaRow).getByRole("button", { name: /taube 2 treffer entfernen/i })).toHaveTextContent("2");

    await user.click(within(annaRow).getByRole("button", { name: /taube 2 als fehler markieren/i }));
    expect(within(annaRow).getByRole("button", { name: /taube 2 fehler entfernen/i })).toHaveTextContent("1");

    await user.click(within(annaRow).getByRole("button", { name: /taube 2 fehler entfernen/i }));
    expect(within(annaRow).getByRole("button", { name: /taube 2 als treffer markieren/i })).toHaveTextContent("-");

    expect(screen.getByText(/ergebnis: 1/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    expect(screen.getByRole("button", { name: /runde starten/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /taube 1 treffer entfernen/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));
    expect(screen.getByText(/anna/i)).toBeInTheDocument();
    expect(screen.queryByText(/entwurf/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /anna/i }));
    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toHaveValue(AUFSICHT);
    expect(screen.getByLabelText(/name schuetze 1/i)).toHaveValue("Anna");
    expect(screen.getByRole("checkbox", { name: /anna ist gast/i })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /anna hat bezahlt/i })).toBeChecked();
  });

  it("loads default prices from static settings and copies current prices into new Runden", async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ preise: { mitgliedCent: 600, gastCent: 900 } })
    } as Response);
    renderApp();

    await waitFor(() => expect(screen.getByText(/preise: mitglied 6,00/i)).toBeInTheDocument());
    expect(screen.queryByLabelText(/^mitglied$/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /preise/i }));
    expect(screen.getByLabelText(/^mitglied$/i)).toHaveValue(6);
    expect(screen.getByLabelText(/^gast$/i)).toHaveValue(9);
    await user.clear(screen.getByLabelText(/^mitglied$/i));
    await user.type(screen.getByLabelText(/^mitglied$/i), "7");
    await user.clear(screen.getByLabelText(/^gast$/i));
    await user.type(screen.getByLabelText(/^gast$/i), "10");
    await user.click(screen.getByRole("button", { name: /schliessen/i }));
    expect(screen.queryByLabelText(/^mitglied$/i)).not.toBeInTheDocument();
    expect(screen.getByText(/preise: mitglied 7,00/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));

    const datenbestand = JSON.parse(localStorage.getItem("trapstand:datenbestand") ?? "{}");
    expect(datenbestand.preise).toEqual({ mitgliedCent: 700, gastCent: 1000 });
    expect(datenbestand.runden[0].preise).toEqual({ mitgliedCent: 700, gastCent: 1000 });
  });

  it("keeps secondary actions in the Einstellungen menu", async () => {
    const user = userEvent.setup();
    renderApp();

    expect(screen.getByRole("button", { name: /neue runde/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /rangliste/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^einstellungen$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^schützen$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^csv$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^backup$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^papierkorb$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /aktualisieren/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^schützen$/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^backup$/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^papierkorb$/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /aktualisieren/i })).toBeInTheDocument();
    expect(screen.getByText(/^import$/i)).toBeInTheDocument();
  });

  it("shows only the scoring table while a Runde is running", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("button", { name: /schuetze hinzufuegen/i }));
    await user.type(screen.getByLabelText(/name schuetze 2/i), "Bernd");

    await startRunde(user);

    expect(screen.getByRole("button", { name: /runde beenden/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^schie(?:ß|ss)aufsicht/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /schuetze hinzufuegen/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^entfernen$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("row", { name: /anna/i })).toHaveStyle({ height: "16.6667%" });
    expect(screen.getByRole("row", { name: /bernd/i })).toHaveStyle({ height: "16.6667%" });
    expect(screen.getAllByRole("row", { name: /freier schützenslot/i })).toHaveLength(4);
  });

  it("requires confirmation before starting a Runde and can cancel back to Schuetzenerfassung", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.selectOptions(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), AUFSICHT);
    await user.click(screen.getByRole("button", { name: /runde starten/i }));

    expect(screen.getByRole("dialog")).toHaveTextContent(/sind alle schuetzen bereit/i);
    expect(screen.queryByRole("table", { name: /rundenerfassung/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /abbrechen/i }));

    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await startRunde(user);
    expect(screen.getByRole("table", { name: /rundenerfassung/i })).toBeInTheDocument();
  });

  it("does not start a Runde without Schiessleiter", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.click(screen.getByRole("button", { name: /runde starten/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/schie(?:ß|ss)aufsicht muss gesetzt sein/i);
    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /rundenerfassung/i })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), AUFSICHT);
    await startRunde(user);
    expect(screen.getByRole("table", { name: /rundenerfassung/i })).toBeInTheDocument();
  });

  it("suggests known shooters globally and applies their guest status", async () => {
    const user = userEvent.setup();
    const previous = createRunde({
      id: "previous",
      rundenzeit: "2026-05-31T11:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    previous.rotte[1].gaststatus = true;
    const otherDay = createRunde({
      id: "other-day",
      rundenzeit: "2026-05-30T11:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Claudia"]
    });
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [previous, otherDay] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("button", { name: /schuetze hinzufuegen/i }));

    const nameInput = screen.getByLabelText(/name schuetze 2/i);
    const listId = nameInput.getAttribute("list");
    const suggestions = Array.from(document.querySelectorAll(`#${listId} option`)).map((option) => option.getAttribute("value"));
    expect(suggestions).toContain("Bernd");
    expect(suggestions).not.toContain("Anna");
    expect(suggestions).toContain("Claudia");

    await user.type(nameInput, "Ber");
    await user.click(screen.getByRole("button", { name: /bernd · gast/i }));
    expect(nameInput).toHaveValue("Bernd");
    expect(screen.getByRole("checkbox", { name: /bernd ist gast/i })).toBeChecked();

    await user.clear(nameInput);
    await user.type(nameInput, "Bernd");
    expect(screen.getByRole("checkbox", { name: /bernd ist gast/i })).toBeChecked();
  });

  it("shows recent global Schuetzen as pills and adds a named row when clicked", async () => {
    const user = userEvent.setup();
    const previous = createRunde({
      id: "previous",
      rundenzeit: "2026-05-30T11:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [previous] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));

    await user.click(screen.getByRole("button", { name: /^anna$/i }));
    expect(screen.getByLabelText(/name schuetze 1/i)).toHaveValue("Anna");

    await user.click(screen.getByRole("button", { name: /^bernd$/i }));
    expect(screen.getByLabelText(/name schuetze 2/i)).toHaveValue("Bernd");
    expect(screen.getAllByRole("button", { name: /^bernd$/i })).toHaveLength(1);
  });

  it("keeps the quick Schuetzen pills fixed while typing a new name", async () => {
    const user = userEvent.setup();
    const previous = createRunde({
      id: "previous",
      rundenzeit: "2026-05-30T11:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna"]
    });
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [previous] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Peter");

    const quickSchuetzen = screen.getByLabelText(/zuletzt verwendete schützen/i);
    expect(within(quickSchuetzen).getByRole("button", { name: /^anna$/i })).toBeInTheDocument();
    expect(within(quickSchuetzen).queryByRole("button", { name: /^p$/i })).not.toBeInTheDocument();
    expect(within(quickSchuetzen).queryByRole("button", { name: /^pe$/i })).not.toBeInTheDocument();
    expect(within(quickSchuetzen).queryByRole("button", { name: /^pet$/i })).not.toBeInTheDocument();
    expect(within(quickSchuetzen).queryByRole("button", { name: /^pete$/i })).not.toBeInTheDocument();
    expect(within(quickSchuetzen).queryByRole("button", { name: /^peter$/i })).not.toBeInTheDocument();
  });

  it("opens a filterable Schuetzen list, creates Schuetzen and deletes unused global Schuetzen", async () => {
    const user = userEvent.setup();
    const previous = createRunde({
      id: "previous",
      rundenzeit: "2026-05-30T11:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [previous] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^schützen$/i }));
    expect(screen.getByRole("heading", { name: /^schützen$/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/neuer schütze/i), "Claudia");
    await user.click(screen.getByRole("button", { name: /schütze anlegen/i }));
    expect(screen.getByText("Claudia")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/schützen filtern/i), "ann");
    expect(screen.getByText("Anna")).toBeInTheDocument();
    expect(screen.queryByText("Bernd")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /anna löschen/i })).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/schützen filtern/i));
    await user.click(screen.getByRole("button", { name: /claudia löschen/i }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/schützen "claudia" löschen/i);
    await user.click(screen.getByRole("button", { name: /^löschen$/i }));
    expect(screen.queryByText("Claudia")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /anna löschen/i }));
    await user.click(screen.getByRole("button", { name: /^löschen$/i }));
    expect(screen.queryByText("Anna")).not.toBeInTheDocument();
  });

  it("edits a global shooter's name and guest status", async () => {
    const user = userEvent.setup();
    const previous = createRunde({
      id: "previous",
      rundenzeit: "2026-05-30T11:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna"]
    });
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [previous] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^schützen$/i }));

    await user.click(screen.getByRole("button", { name: /anna bearbeiten/i }));
    const editInput = screen.getByLabelText(/name bearbeiten für anna/i);
    await user.clear(editInput);
    await user.type(editInput, "Anna Maria");
    await user.click(screen.getByRole("button", { name: /speichern/i }));

    expect(screen.getByText("Anna Maria")).toBeInTheDocument();
    expect(screen.queryByText(/^anna$/i)).not.toBeInTheDocument();

    const gastCheckbox = screen.getByRole("checkbox", { name: /anna maria als gast markieren/i });
    expect(gastCheckbox).not.toBeChecked();
    await user.click(gastCheckbox);
    expect(gastCheckbox).toBeChecked();
  });

  it("removes a shooter from a running round after confirmation", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("button", { name: /schuetze hinzufuegen/i }));
    await user.type(screen.getByLabelText(/name schuetze 2/i), "Bernd");

    await startRunde(user);

    const berndRow = screen.getByRole("row", { name: /bernd/i });
    await user.click(within(berndRow).getByRole("button", { name: /bernd entfernen/i }));

    expect(screen.getByRole("dialog")).toHaveTextContent(/schützen aus laufender runde entfernen/i);

    await user.click(screen.getByRole("button", { name: /abbrechen/i }));
    expect(screen.getByRole("row", { name: /bernd/i })).toBeInTheDocument();

    await user.click(within(berndRow).getByRole("button", { name: /bernd entfernen/i }));
    await user.click(screen.getByRole("button", { name: /^entfernen$/i }));

    expect(screen.queryByRole("row", { name: /bernd/i })).not.toBeInTheDocument();
    expect(screen.getByRole("row", { name: /anna/i })).toBeInTheDocument();
  });

  it("shows Schuetzen rankings by top result and average result", async () => {
    const anna25 = createRunde({
      id: "anna25",
      rundenzeit: "2026-05-30T10:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    anna25.rotte[0].tauben = anna25.rotte[0].tauben.map((taube) => ({ ...taube, status: "getroffen" }));
    anna25.rotte[1].tauben = anna25.rotte[1].tauben.map((taube, index) => ({ ...taube, status: index < 24 ? "getroffen" : "verfehlt" }));
    const anna20 = createRunde({
      id: "anna20",
      rundenzeit: "2026-05-30T12:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Claudia"]
    });
    anna20.rotte[0].tauben = anna20.rotte[0].tauben.map((taube, index) => ({ ...taube, status: index < 20 ? "getroffen" : "verfehlt" }));
    anna20.rotte[1].tauben = anna20.rotte[1].tauben.map((taube, index) => ({ ...taube, status: index < 23 ? "getroffen" : "verfehlt" }));
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [anna25, anna20] }));
    renderApp([]);

    await userEvent.click(screen.getByRole("button", { name: /rangliste/i }));

    const topRanking = screen.getByRole("table", { name: /rangliste top ergebnis/i });
    expect(within(topRanking).getAllByRole("row").map((row) => row.textContent)).toEqual([
      "RangSchuetzeTop ErgebnisRunden",
      "1.Anna252",
      "2.Bernd241",
      "3.Claudia231"
    ]);

    const averageRanking = screen.getByRole("table", { name: /rangliste durchschnitt/i });
    expect(within(averageRanking).getAllByRole("row").map((row) => row.textContent)).toEqual([
      "RangSchuetzeDurchschnittRunden",
      "1.Bernd24,01",
      "2.Claudia23,01",
      "3.Anna22,52"
    ]);
  });

  it("shows the average result over time as a curve on the ranking page", async () => {
    const first = createRunde({
      id: "first",
      rundenzeit: "2026-05-30T10:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    first.rotte[0].tauben = first.rotte[0].tauben.map((taube, index) => ({ ...taube, status: index < 20 ? "getroffen" : "verfehlt" }));
    first.rotte[1].tauben = first.rotte[1].tauben.map((taube, index) => ({ ...taube, status: index < 10 ? "getroffen" : "verfehlt" }));

    const second = createRunde({
      id: "second",
      rundenzeit: "2026-06-30T12:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    second.rotte[0].tauben = second.rotte[0].tauben.map((taube, index) => ({ ...taube, status: index < 24 ? "getroffen" : "verfehlt" }));
    second.rotte[1].tauben = second.rotte[1].tauben.map((taube, index) => ({ ...taube, status: index < 16 ? "getroffen" : "verfehlt" }));
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [second, first] }));
    renderApp();

    await userEvent.click(screen.getByRole("button", { name: /rangliste/i }));

    const chart = screen.getByRole("img", { name: /durchschnitt über zeit/i });
    expect(chart).toBeInTheDocument();
    expect(chart).toHaveAttribute("preserveAspectRatio", "xMidYMid meet");
    expect(chart.querySelector("polyline.chart-line")).toHaveAttribute("points", expect.stringContaining(" "));
    expect(chart.querySelectorAll("circle.chart-point")).toHaveLength(2);
    expect(screen.getByText("Mai 2026 · 15,0")).toBeInTheDocument();
    expect(screen.getByText("Juni 2026 · 20,0")).toBeInTheDocument();
  });

  it("shows a just recorded Runde in the Schuetzen rankings", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Dieter");
    await startRunde(user);
    await user.click(screen.getByRole("button", { name: /^treffer$/i }));
    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));
    await user.click(screen.getByRole("button", { name: /rangliste/i }));

    const topRanking = screen.getByRole("table", { name: /rangliste top ergebnis/i });
    expect(within(topRanking).getByRole("row", { name: /dieter/i })).toHaveTextContent("1");

    const averageRanking = screen.getByRole("table", { name: /rangliste durchschnitt/i });
    expect(within(averageRanking).getByRole("row", { name: /dieter/i })).toHaveTextContent("1,0");
  });

  it("offers only the Schiessaufsicht-Liste for selection", async () => {
    const user = userEvent.setup();
    renderApp(["Stefan Beispiel", "Dieter Muster"]);

    await user.click(screen.getByRole("button", { name: /neue runde/i }));

    const select = screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i);
    const optionen = within(select).getAllByRole("option").map((option) => option.textContent);
    expect(optionen).toEqual(["Bitte auswählen", "Dieter Muster", "Stefan Beispiel"]);

    await user.selectOptions(select, "Stefan Beispiel");
    expect(select).toHaveValue("Stefan Beispiel");
  });

  it("manages the Schiessaufsicht-Liste from the Schuetzen", async () => {
    const user = userEvent.setup();
    new LocalDatenbestand().saveSchuetze("Klaus Zühlsdorf");
    renderApp([]);

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^schießaufsicht$/i }));
    expect(screen.getByText(/noch keine schießaufsicht angelegt/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/schütze als schießaufsicht/i), "Klaus Zühlsdorf");
    await user.click(screen.getByRole("button", { name: /^hinzufügen$/i }));
    expect(within(screen.getByRole("list", { name: /schießaufsicht-liste/i })).getByText("Klaus Zühlsdorf")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /zurück zur liste/i }));
    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.selectOptions(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), "Klaus Zühlsdorf");
    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toHaveValue("Klaus Zühlsdorf");

    await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));
    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^schießaufsicht$/i }));
    await user.click(screen.getByRole("button", { name: /klaus zühlsdorf aus schießaufsicht entfernen/i }));
    expect(screen.getByText(/noch keine schießaufsicht angelegt/i)).toBeInTheDocument();
  });

  it("prefills the Schiessleiter from the first Runde of the same day", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "trapstand:datenbestand",
      JSON.stringify({
        runden: [
          createRunde({
            id: "zweite",
            rundenzeit: "2026-05-31T19:00",
            schiessleiter: "Stefan Beispiel",
            schuetzenNamen: ["Anna"]
          }),
          createRunde({
            id: "erste",
            rundenzeit: "2026-05-31T18:00",
            schiessleiter: "Dieter Muster",
            schuetzenNamen: ["Bernd"]
          }),
          createRunde({
            id: "anderer-tag",
            rundenzeit: "2026-05-30T18:00",
            schiessleiter: "Udo Alt",
            schuetzenNamen: ["Claudia"]
          })
        ]
      })
    );
    renderApp(["Stefan Beispiel", "Dieter Muster", "Udo Alt"]);

    await user.click(screen.getByRole("button", { name: /neue runde/i }));

    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toHaveValue("Dieter Muster");
  });

  it("does not prefill a Schiessleiter that is not in the Schiessaufsicht-Liste", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "trapstand:datenbestand",
      JSON.stringify({
        runden: [
          createRunde({
            id: "alt",
            rundenzeit: "2026-05-30T18:00",
            schiessleiter: "Zühlsdorf",
            schuetzenNamen: ["Claudia"]
          })
        ]
      })
    );
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));

    const select = screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i);
    expect(select).toHaveValue("");
    expect(within(select).queryByRole("option", { name: /zühlsdorf/i })).not.toBeInTheDocument();
  });

  it("keeps an old Schiessleiter that is not in the list visible on existing Runden", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "trapstand:datenbestand",
      JSON.stringify({
        runden: [
          createRunde({
            id: "alt",
            rundenzeit: "2026-05-30T18:00",
            schiessleiter: "Zühlsdorf",
            schuetzenNamen: ["Claudia"]
          })
        ]
      })
    );
    renderApp();

    await user.click(screen.getByRole("button", { name: /claudia/i }));

    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toHaveValue("Zühlsdorf");
    expect(screen.getByRole("option", { name: /zühlsdorf \(nicht in liste\)/i })).toBeInTheDocument();
  });

  it("records the active shooter with large Treffer and Gefehlt buttons", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("button", { name: /schuetze hinzufuegen/i }));
    await user.type(screen.getByLabelText(/name schuetze 2/i), "Bernd");

    await startRunde(user);

    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("group", { name: /^taube 1$/i })).toHaveAttribute("aria-current", "true");

    await user.click(screen.getByRole("button", { name: /^treffer$/i }));

    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("button", { name: /taube 1 treffer entfernen/i })).toHaveTextContent("1");
    expect(within(screen.getByRole("row", { name: /bernd/i })).getByRole("group", { name: /^taube 1$/i })).toHaveAttribute("aria-current", "true");

    await user.click(screen.getByRole("button", { name: /^gefehlt$/i }));

    expect(within(screen.getByRole("row", { name: /bernd/i })).getByRole("button", { name: /taube 1 fehler entfernen/i })).toHaveTextContent("0");
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("group", { name: /^taube 2$/i })).toHaveAttribute("aria-current", "true");
  });

  it("warns when the last Taube begins and asks for safety confirmation after all Tauben are shot", async () => {
    const user = userEvent.setup();
    const runde = createRunde({
      id: "fast-fertig",
      rundenzeit: "2026-05-31T13:15",
      schiessleiter: "Max Leiter",
      schuetzenNamen: ["Anna"]
    });
    runde.rotte[0].tauben = runde.rotte[0].tauben.map((taube) => (taube.nummer < 25 ? { ...taube, status: "getroffen" } : taube));
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [runde] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /anna/i }));
    await startRunde(user);

    expect(screen.getByText(/letzte runde beginnt/i)).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("group", { name: /^taube 25$/i })).toHaveAttribute("aria-current", "true");

    await user.click(screen.getByRole("button", { name: /^treffer$/i }));

    expect(screen.getByRole("dialog")).toHaveTextContent(/sicherheit hergestellt/i);
    expect(screen.getByRole("button", { name: /^treffer$/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /^ok$/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^treffer$/i })).toBeDisabled();
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("button", { name: /taube 25 treffer entfernen/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    expect(screen.getByRole("button", { name: /runde entsperren/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/name schuetze 1/i)).toBeDisabled();
    await startRunde(user);
    expect(screen.getByRole("button", { name: /^treffer$/i })).toBeDisabled();
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("button", { name: /taube 25 treffer entfernen/i })).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers PWA refresh only from the list view", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /aktualisieren/i }));
    expect(refreshPwa).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    expect(screen.queryByRole("button", { name: /aktualisieren/i })).not.toBeInTheDocument();
    await startRunde(user);
    expect(screen.queryByRole("button", { name: /aktualisieren/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    await user.click(screen.getByRole("button", { name: /druckansicht/i }));
    expect(screen.queryByRole("button", { name: /aktualisieren/i })).not.toBeInTheDocument();

    expect(refreshPwa).toHaveBeenCalledTimes(1);
  });

  it("shows Druckansicht, exports selected day as CSV and soft-deletes a Runde", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.selectOptions(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), AUFSICHT);
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Bernd");
    await startRunde(user);
    const berndRow = screen.getByRole("row", { name: /bernd/i });
    await user.click(within(berndRow).getByRole("button", { name: /taube 1 als treffer markieren/i }));

    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    await user.click(screen.getByRole("button", { name: /druckansicht/i }));
    expect(screen.getByRole("heading", { name: /druckansicht/i })).toBeInTheDocument();
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^zwischenstand 1$/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /zurueck/i }));

    await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));
    await user.click(screen.getByRole("button", { name: /tag ausdrucken/i }));
    await user.click(screen.getByRole("button", { name: /^csv$/i }));
    await user.click(screen.getByRole("button", { name: /zurueck/i }));
    expect(screen.getByRole("status")).toHaveTextContent(/csv-export vorbereitet/i);

    const row = screen.getByRole("listitem");
    await user.click(within(row).getByRole("button", { name: /l[oö]eschen/i }));
    expect(screen.getByText(/keine runden/i)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Runde geloescht./i);

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^papierkorb$/i }));
    expect(screen.getByRole("heading", { name: /^papierkorb$/i })).toBeInTheDocument();
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /zur(ue|ü)ck zur liste/i }));
    expect(screen.queryByRole("heading", { name: /^papierkorb$/i })).not.toBeInTheDocument();
  });

  it("soft-deleted Runde appears in Papierkorb and can be restored", async () => {
    const user = userEvent.setup();
    renderApp();

    await createBerndRunde(user);
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    const row = screen.getByRole("listitem");
    await user.click(within(row).getByRole("button", { name: /l[oö]eschen/i }));
    expect(screen.queryByText(/bernd/i)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Runde geloescht./i);

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^papierkorb$/i }));
    expect(screen.getByRole("heading", { name: /^papierkorb$/i })).toBeInTheDocument();
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /wiederherstellen/i }));
    expect(screen.queryByText(/bernd/i)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Runde wiederhergestellt./i);
  });

  it("restoring a Runde returns it to the list", async () => {
    const user = userEvent.setup();
    renderApp();

    await createBerndRunde(user);
    const row = screen.getByRole("listitem");
    await user.click(within(row).getByRole("button", { name: /l[oö]eschen/i }));

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^papierkorb$/i }));
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /wiederherstellen/i }));
    expect(screen.getByRole("status")).toHaveTextContent(/Runde wiederhergestellt./i);

    await user.click(screen.getByRole("button", { name: /zur(ue|ü)ck zur liste/i }));
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();
  });

  it("permanent delete requires typed confirmation and removes the Runde", async () => {
    const user = userEvent.setup();
    renderApp();

    await createBerndRunde(user);
    const row = screen.getByRole("listitem");
    await user.click(within(row).getByRole("button", { name: /l[oö]eschen/i }));

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^papierkorb$/i }));
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /runde endgueltig loeschen/i }));
    const confirmInput = screen.getByRole("textbox", { name: /zum bestaetigen loeschen eingeben/i });
    await user.clear(confirmInput);
    await user.type(confirmInput, "Löschen");
    expect(screen.getByRole("button", { name: /runde endgueltig loeschen bestaetigen/i })).toBeDisabled();

    await user.clear(confirmInput);
    await user.type(confirmInput, "Loeschen");
    await user.click(screen.getByRole("button", { name: /runde endgueltig loeschen bestaetigen/i }));
    expect(screen.getByText(/keine geloeschten runden/i)).toBeInTheDocument();
    expect(screen.queryByText(/bernd/i)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Runde endgueltig geloescht./i);
  });

  it("canceling permanent delete keeps the Runde in Papierkorb", async () => {
    const user = userEvent.setup();
    renderApp();

    await createBerndRunde(user);
    const row = screen.getByRole("listitem");
    await user.click(within(row).getByRole("button", { name: /l[oö]eschen/i }));

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^papierkorb$/i }));
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /runde endgueltig loeschen/i }));
    let confirmInput = screen.getByRole("textbox", { name: /zum bestaetigen loeschen eingeben/i });
    await user.clear(confirmInput);
    await user.type(confirmInput, "Anderer Text");
    await user.click(screen.getByRole("button", { name: /abbrechen/i }));
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /runde endgueltig loeschen/i }));
    confirmInput = screen.getByRole("textbox", { name: /zum bestaetigen loeschen eingeben/i });
    await user.clear(confirmInput);
    await user.click(screen.getByRole("button", { name: /abbrechen/i }));
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();
  });

  it("locks adding Schuetzen after the first Rundeneintrag but still allows removing them", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("button", { name: /schuetze hinzufuegen/i }));
    expect(screen.getByLabelText(/name schuetze 2/i)).toBeInTheDocument();

    await startRunde(user);
    const annaRow = screen.getByRole("row", { name: /anna/i });
    await user.click(within(annaRow).getByRole("button", { name: /taube 1 als treffer markieren/i }));

    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    expect(screen.getByRole("button", { name: /schuetze hinzufuegen/i })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /^entfernen$/i })[0]).not.toBeDisabled();
    expect(screen.queryByText(/rotte gesperrt/i)).not.toBeInTheDocument();
  });

  it("locks and unlocks a finished Runde so Ergebnisse cannot be changed", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await startRunde(user);
    let annaRow = screen.getByRole("row", { name: /anna/i });
    await user.click(within(annaRow).getByRole("button", { name: /taube 1 als treffer markieren/i }));

    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    await user.click(screen.getByRole("button", { name: /runde sperren/i }));

    expect(screen.getByRole("heading", { name: /rundenliste/i })).toBeInTheDocument();
    expect(screen.getAllByText(/gesperrt/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/0 gaeste/i)).toBeInTheDocument();
    expect(screen.getByText(/1 unbezahlt/i)).toBeInTheDocument();
    expect(screen.queryByText(/entwurf/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /anna/i }));
    expect(screen.getByLabelText(/rundenzeit/i)).toBeDisabled();
    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).toBeDisabled();
    expect(screen.getByLabelText(/name schuetze 1/i)).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /anna ist gast/i })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /anna hat bezahlt/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /schuetze hinzufuegen/i })).toBeDisabled();
    await startRunde(user);
    expect(screen.getByRole("button", { name: /^treffer$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^gefehlt$/i })).toBeDisabled();
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("button", { name: /taube 1 treffer entfernen/i })).toBeDisabled();
    expect(within(screen.getByRole("row", { name: /anna/i })).getByRole("button", { name: /taube 1 als fehler markieren/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /runde beenden/i }));
    await user.click(screen.getByRole("button", { name: /runde entsperren/i }));
    expect(screen.queryByText(/runde gesperrt/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/rundenzeit/i)).not.toBeDisabled();
    expect(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i)).not.toBeDisabled();
    expect(screen.getByLabelText(/name schuetze 1/i)).not.toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /anna ist gast/i })).not.toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /anna hat bezahlt/i })).not.toBeDisabled();
    await startRunde(user);
    expect(screen.getByRole("button", { name: /taube 1 treffer entfernen/i })).not.toBeDisabled();
  });

  it("shows five Tauben at a time with navigation on phone width", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await startRunde(user);

    expect(screen.getByText(/tauben 1-5 von 25/i)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "1" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "5" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "6" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /naechste tauben/i }));

    expect(screen.getByText(/tauben 6-10 von 25/i)).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "1" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "6" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "10" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /taube 6 als treffer markieren/i }));
    expect(screen.getByRole("button", { name: /taube 6 treffer entfernen/i })).toHaveTextContent("1");
  });

  it("switches Druckansicht between Einzelergebnisse and Zusammenfassung", async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole("button", { name: /neue runde/i }));
    await user.clear(screen.getByLabelText(/name schuetze 1/i));
    await user.type(screen.getByLabelText(/name schuetze 1/i), "Anna");
    await user.click(screen.getByRole("checkbox", { name: /anna ist gast/i }));
    await user.click(screen.getByRole("checkbox", { name: /anna hat bezahlt/i }));
    await startRunde(user);
    await user.click(screen.getByRole("button", { name: /taube 1 als treffer markieren/i }));
    await user.click(screen.getByRole("button", { name: /runde beenden/i }));

    await user.click(screen.getByRole("button", { name: /druckansicht/i }));
    expect(screen.getByRole("columnheader", { name: /^zwischenstand 1$/i })).toBeInTheDocument();
    expect(screen.getByText(/ort, datum und unterschrift der standaufsicht/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /zusammenfassung/i }));

    expect(screen.queryByRole("columnheader", { name: /^zwischenstand 1$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^gast$/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^ergebnis$/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^bezahlt$/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /einzelergebnisse/i }));
    expect(screen.getByRole("columnheader", { name: /^zwischenstand 1$/i })).toBeInTheDocument();
  });

  it("filters Runden by day, defaults to today and can show all days newest first", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "trapstand:datenbestand",
      JSON.stringify({
        runden: [
          createRunde({
            id: "heute",
            rundenzeit: "2026-05-31T18:00",
            schiessleiter: "Leiter Heute",
            schuetzenNamen: ["Heute Schuetze"]
          }),
          createRunde({
            id: "gestern-spaet",
            rundenzeit: "2026-05-30T20:00",
            schiessleiter: "Leiter Spaet",
            schuetzenNamen: ["Gestern Spaet"]
          }),
          createRunde({
            id: "gestern-frueh",
            rundenzeit: "2026-05-30T18:00",
            schiessleiter: "Leiter Frueh",
            schuetzenNamen: ["Gestern Frueh"]
          })
        ]
      })
    );

    renderApp();

    expect(screen.getByLabelText(/tag/i)).toHaveValue("2026-05-31");
    expect(screen.getByText(/heute schuetze/i)).toBeInTheDocument();
    expect(screen.queryByText(/gestern spaet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/gestern frueh/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /tag ausdrucken/i })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/tag/i), "alle");
    expect(screen.queryByRole("button", { name: /tag ausdrucken/i })).not.toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText(/heute schuetze/i)).toBeInTheDocument();
    expect(within(rows[1]).getByText(/gestern spaet/i)).toBeInTheDocument();
    expect(within(rows[2]).getByText(/gestern frueh/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/tag/i), "2026-05-30");
    expect(screen.queryByText(/heute schuetze/i)).not.toBeInTheDocument();
    expect(screen.getByText(/gestern spaet/i)).toBeInTheDocument();
    expect(screen.getByText(/gestern frueh/i)).toBeInTheDocument();
  });

  it("prints all Runden of the selected day", async () => {
    const user = userEvent.setup();
    const erste = createRunde({
      id: "erste",
      rundenzeit: "2026-05-31T18:00",
      schiessleiter: "Leiter Eins",
      schuetzenNamen: ["Anna"],
      preise: { mitgliedCent: 500, gastCent: 800 }
    });
    erste.rotte[0].zahlungsstatus = true;
    const zweite = createRunde({
      id: "zweite",
      rundenzeit: "2026-05-31T20:00",
      schiessleiter: "Leiter Zwei",
      schuetzenNamen: ["Bernd"],
      preise: { mitgliedCent: 500, gastCent: 800 }
    });
    zweite.rotte[0].gaststatus = true;
    zweite.rotte[0].zahlungsstatus = true;
    localStorage.setItem(
      "trapstand:datenbestand",
      JSON.stringify({
        runden: [
          erste,
          zweite,
          createRunde({
            id: "alt",
            rundenzeit: "2026-05-30T18:00",
            schiessleiter: "Leiter Alt",
            schuetzenNamen: ["Claudia"]
          })
        ]
      })
    );

    renderApp();

    await user.click(screen.getByRole("button", { name: /tag ausdrucken/i }));

    expect(screen.getByRole("heading", { name: /druckansicht/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^csv$/i })).toBeInTheDocument();
    expect(screen.getByText(/leiter eins/i)).toBeInTheDocument();
    expect(screen.getByText(/leiter zwei/i)).toBeInTheDocument();
    expect(screen.queryByText(/leiter alt/i)).not.toBeInTheDocument();
    expect(screen.getByText(/anna/i)).toBeInTheDocument();
    expect(screen.getByText(/bernd/i)).toBeInTheDocument();
    expect(screen.getByText(/rundengeld: mitglieder 5,00.*gäste 0,00.*gesamt 5,00/i)).toBeInTheDocument();
    expect(screen.getByText(/rundengeld: mitglieder 0,00.*gäste 8,00.*gesamt 8,00/i)).toBeInTheDocument();
    expect(screen.getByText(/rundengeld gesamt: mitglieder 5,00.*gäste 8,00.*gesamt 13,00/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /zusammenfassung/i }));
    expect(screen.getAllByRole("columnheader", { name: /^gast$/i })).toHaveLength(2);
  });

  it("marks all day rounds for a shooter as paid", async () => {
    const user = userEvent.setup();
    const first = createRunde({
      id: "erste",
      rundenzeit: "2026-05-31T18:00",
      schiessleiter: "Leiter Eins",
      schuetzenNamen: ["Anna", "Bernd"]
    });
    first.rotte[1].gaststatus = true;
    const second = createRunde({
      id: "zweite",
      rundenzeit: "2026-05-31T20:00",
      schiessleiter: "Leiter Zwei",
      schuetzenNamen: ["Bernd"]
    });
    const otherDay = createRunde({
      id: "alt",
      rundenzeit: "2026-05-30T18:00",
      schiessleiter: "Leiter Alt",
      schuetzenNamen: ["Bernd"]
    });
    localStorage.setItem("trapstand:datenbestand", JSON.stringify({ runden: [first, second, otherDay] }));
    renderApp();

    await user.click(screen.getByRole("button", { name: /^bezahlen$/i }));

    expect(screen.getByRole("dialog")).toHaveTextContent(/bernd/i);
    expect(screen.getByRole("dialog")).toHaveTextContent(/2 runden/i);
    expect(screen.getByRole("dialog")).toHaveTextContent(/gast/i);
    expect(screen.getByRole("dialog")).toHaveTextContent(/13,00\s*€/i);
    expect(screen.getByRole("dialog")).toHaveTextContent(/summe/i);

    await user.click(screen.getByRole("checkbox", { name: /bernd bezahlt/i }));
    await user.click(screen.getByRole("button", { name: /schliessen/i }));

    await user.click(screen.getByRole("button", { name: /bernd.*31.05.2026 20:00/i }));
    expect(screen.getByRole("checkbox", { name: /bernd hat bezahlt/i })).not.toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /bernd hat bezahlt/i })).toBeChecked();

    await user.click(screen.getByRole("button", { name: /zurueck zur liste/i }));
    await user.selectOptions(screen.getByLabelText(/tag/i), "2026-05-30");
    await user.click(screen.getByRole("button", { name: /bernd/i }));
    expect(screen.getByRole("checkbox", { name: /bernd hat bezahlt/i })).not.toBeChecked();
  });

  it("shares Backup as a text file when application/json is not shareable", async () => {
    const user = userEvent.setup();
    const share = vi.fn();
    const canShare = vi.fn((payload: ShareData) => {
      const file = payload.files?.[0];
      return file?.name === "trapstand-backup.json" && file.type === "text/plain";
    });
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: canShare });

    renderApp();

    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /^backup$/i }));

    await waitFor(() => expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "trapstand-backup.json",
        files: [expect.objectContaining({ name: "trapstand-backup.json", type: "text/plain" })]
      })
    ));
    expect(canShare).toHaveBeenCalled();
  });

  it("shares CSV as a text file when text/csv is not shareable", async () => {
    const user = userEvent.setup();
    const share = vi.fn();
    const canShare = vi.fn((payload: ShareData) => {
      const file = payload.files?.[0];
      return file?.name === "trapstand-2026-05-31.csv" && file.type === "text/plain";
    });
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: canShare });

    localStorage.setItem(
      "trapstand:datenbestand",
      JSON.stringify({
        runden: [
          createRunde({
            id: "runde-1",
            rundenzeit: "2026-05-31T18:00",
            schiessleiter: "Leiter",
            schuetzenNamen: ["Anna"]
          })
        ]
      })
    );
    renderApp();

    await user.click(screen.getByRole("button", { name: /tag ausdrucken/i }));
    await user.click(screen.getByRole("button", { name: /^csv$/i }));

    await waitFor(() => expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "trapstand-2026-05-31.csv",
        files: [expect.objectContaining({ name: "trapstand-2026-05-31.csv", type: "text/plain" })]
      })
    ));
    expect(canShare).toHaveBeenCalledWith(
      expect.objectContaining({
        files: [expect.objectContaining({ name: "trapstand-2026-05-31.csv", type: "text/csv" })]
      })
    );
  });

  it("removes status messages after a few seconds", async () => {
    vi.useFakeTimers();
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^backup$/i }));
    await act(async () => {});

    expect(screen.getByRole("status")).toHaveTextContent(/backup-export vorbereitet/i);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("RundenEditor kostenlos", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("shows Kostenlos checkbox", () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /neue runde/i }));
    expect(screen.getByRole("checkbox", { name: /ist kostenlos/i })).toBeInTheDocument();
  });

  it("unchecks Bezahlt when Kostenlos is checked", () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /neue runde/i }));

    const nameInput = screen.getByLabelText(/name schuetze 1/i);
    fireEvent.change(nameInput, { target: { value: "Anna" } });

    const bezahltCheckbox = screen.getByRole("checkbox", { name: /hat bezahlt/i });
    fireEvent.click(bezahltCheckbox);
    expect(bezahltCheckbox).toBeChecked();

    const kostenlosCheckbox = screen.getByRole("checkbox", { name: /ist kostenlos/i });
    fireEvent.click(kostenlosCheckbox);
    expect(kostenlosCheckbox).toBeChecked();
    expect(bezahltCheckbox).not.toBeChecked();
    expect(bezahltCheckbox).toBeDisabled();
  });
});

describe("Schiessleiter freirunde", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("marks schiessleiter as kostenlos when added as shooter", () => {
    renderApp(["Leo Lustig"]);
    fireEvent.click(screen.getByRole("button", { name: /neue runde/i }));

    const schiessleiterInput = screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i);
    fireEvent.change(schiessleiterInput, { target: { value: "Leo Lustig" } });

    const shooterInput = screen.getByLabelText(/name schuetze 1/i);
    fireEvent.change(shooterInput, { target: { value: "Leo Lustig" } });

    const kostenlosCheckbox = screen.getByRole("checkbox", { name: /leo lustig ist kostenlos/i });
    expect(kostenlosCheckbox).toBeChecked();
  });

  it("marks shooter as kostenlos when the Schiessleiter is selected after the shooter", () => {
    renderApp(["Leo Lustig"]);
    fireEvent.click(screen.getByRole("button", { name: /neue runde/i }));

    fireEvent.change(screen.getByLabelText(/name schuetze 1/i), { target: { value: "Leo Lustig" } });
    expect(screen.getByRole("checkbox", { name: /leo lustig ist kostenlos/i })).not.toBeChecked();

    fireEvent.change(screen.getByLabelText(/^schie(?:ß|ss)aufsicht/i), { target: { value: "Leo Lustig" } });
    expect(screen.getByRole("checkbox", { name: /leo lustig ist kostenlos/i })).toBeChecked();
  });
});

describe("RundenListe kostenlos", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("does not count kostenlos shooters as unbezahlt", () => {
    const store = new LocalDatenbestand();
    let runde = createRunde({
      id: "r1",
      rundenzeit: "2026-07-05T10:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Bernd"]
    });
    runde = {
      ...runde,
      rotte: runde.rotte.map((schuetze) => ({
        ...schuetze,
        kostenlos: true,
        tauben: schuetze.tauben.map((taube) => ({ ...taube, status: "getroffen" as const }))
      }))
    };
    store.save(runde);

    renderApp();
    expect(screen.getByText(/0 unbezahlt/i)).toBeInTheDocument();
  });
});

describe("DayPaymentDialog kostenlos", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("shows kostenlos shooter with zero amount and disabled checkbox", () => {
    const store = new LocalDatenbestand();
    let runde = createRunde({
      id: "r1",
      rundenzeit: "2026-07-05T10:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Bernd"]
    });
    runde = {
      ...runde,
      rotte: runde.rotte.map((schuetze) => ({
        ...schuetze,
        kostenlos: true,
        tauben: schuetze.tauben.map((taube) => ({ ...taube, status: "getroffen" as const }))
      }))
    };
    store.save(runde);

    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /bezahlen/i }));

    const berndRow = screen.getByRole("checkbox", { name: /bernd bezahlt/i }).closest("label")!;
    expect(within(berndRow).getByText(/0,00 €/i)).toBeInTheDocument();
    expect(within(berndRow).getByText(/kostenlos/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /bernd bezahlt/i })).toBeDisabled();
  });
});

describe("Druckansicht kostenlos und datum", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("shows kostenlos column and german date", () => {
    const store = new LocalDatenbestand();
    let runde = createRunde({
      id: "r1",
      rundenzeit: "2026-07-05T10:00",
      schiessleiter: "Leiter",
      schuetzenNamen: ["Bernd"]
    });
    runde = {
      ...runde,
      rotte: runde.rotte.map((schuetze) => ({
        ...schuetze,
        kostenlos: true,
        tauben: schuetze.tauben.map((taube) => ({ ...taube, status: "getroffen" as const }))
      }))
    };
    store.save(runde);

    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /bernd/i }));
    fireEvent.click(screen.getByRole("button", { name: /druckansicht/i }));

    expect(screen.getByText(/kostenlos/i)).toBeInTheDocument();
    expect(screen.getByText(/05\.07\.2026/i)).toBeInTheDocument();
  });
});

describe("Zeitraum drucken", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: vi.fn(() => Promise.reject(new Error("Keine Settings"))) });
    localStorage.clear();
  });

  it("prints all Runden between Start- und Enddatum from the Einstellungen menu", async () => {
    const user = userEvent.setup();
    const store = new LocalDatenbestand();
    store.save(createRunde({ id: "r1", rundenzeit: "2026-07-03T10:00", schiessleiter: "Leiter", schuetzenNamen: ["Anna"] }));
    store.save(createRunde({ id: "r2", rundenzeit: "2026-07-05T10:00", schiessleiter: "Leiter", schuetzenNamen: ["Bernd"] }));
    store.save(createRunde({ id: "r3", rundenzeit: "2026-07-09T10:00", schiessleiter: "Leiter", schuetzenNamen: ["Clara"] }));

    render(<App />);
    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /zeitraum drucken/i }));

    const dialog = screen.getByRole("dialog", { name: /zeitraum drucken/i });
    fireEvent.change(within(dialog).getByLabelText(/startdatum/i), { target: { value: "2026-07-01" } });
    fireEvent.change(within(dialog).getByLabelText(/enddatum/i), { target: { value: "2026-07-05" } });
    expect(within(dialog).getByText(/2 runden an 2 tagen/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /druckansicht/i }));

    expect(screen.getByRole("heading", { name: /druckansicht/i })).toBeInTheDocument();
    expect(screen.getByText(/zeitraum 01\.07\.2026 – 05\.07\.2026/i)).toBeInTheDocument();
    expect(screen.getByText("Anna")).toBeInTheDocument();
    expect(screen.getByText("Bernd")).toBeInTheDocument();
    expect(screen.queryByText("Clara")).not.toBeInTheDocument();
    const dates = screen.getAllByText(/schießleiter: leiter/i).map((element) => element.textContent);
    expect(dates[0]).toMatch(/03\.07\.2026/);
    expect(dates[1]).toMatch(/05\.07\.2026/);
  });

  it("disables printing for an empty or invalid Zeitraum", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /^einstellungen$/i }));
    await user.click(screen.getByRole("menuitem", { name: /zeitraum drucken/i }));

    const dialog = screen.getByRole("dialog", { name: /zeitraum drucken/i });
    expect(within(dialog).getByText(/keine runden in diesem zeitraum/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /druckansicht/i })).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText(/startdatum/i), { target: { value: "2026-08-10" } });
    fireEvent.change(within(dialog).getByLabelText(/enddatum/i), { target: { value: "2026-08-01" } });
    expect(within(dialog).getByText(/startdatum darf nicht nach dem enddatum/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /abbrechen/i }));
    expect(screen.queryByRole("dialog", { name: /zeitraum drucken/i })).not.toBeInTheDocument();
  });
});
