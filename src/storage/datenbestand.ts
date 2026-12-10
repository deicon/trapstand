import type { Datenbestand, GespeicherterSchuetze, Runde, RundenPreise, SchiessaufsichtEintrag } from "../domain/model";
import { DEFAULT_PREISE, isVollstaendigeRunde } from "../domain/runden";
import { markPending } from "../sync/pending";

export class LocalDatenbestand {
  constructor(private readonly key = "trapstand:datenbestand") {}

  list(): Runde[] {
    return this.read()
      .runden.filter((runde) => !runde.geloescht)
      .sort((a, b) => b.rundenzeit.localeCompare(a.rundenzeit));
  }

  listGeloescht(): Runde[] {
    return this.read()
      .runden.filter((runde) => runde.geloescht === true)
      .sort((a, b) => b.rundenzeit.localeCompare(a.rundenzeit));
  }

  getPreise(): RundenPreise {
    return { ...(this.read().preise ?? DEFAULT_PREISE) };
  }

  listSchuetzen(): GespeicherterSchuetze[] {
    return sortSchuetzen(this.read().schuetzen ?? []);
  }

  // Aktive Schiessaufsichten, aufgeloest auf die referenzierten Schuetzen
  // (alphabetisch). Eintraege, deren Schuetze geloescht wurde, entfallen.
  listSchiessaufsicht(): GespeicherterSchuetze[] {
    const datenbestand = this.read();
    const schuetzenById = new Map((datenbestand.schuetzen ?? []).map((schuetze) => [schuetze.id, schuetze]));
    return (datenbestand.schiessaufsicht ?? [])
      .filter((eintrag) => eintrag.aktiv)
      .map((eintrag) => schuetzenById.get(eintrag.schuetzeId))
      .filter((schuetze): schuetze is GespeicherterSchuetze => schuetze !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  setSchiessaufsicht(schuetzeId: string, aktiv: boolean): void {
    const datenbestand = this.read();
    const eintrag: SchiessaufsichtEintrag = { schuetzeId, aktiv, geaendert: toLocalIsoString(new Date()) };
    this.write({
      ...datenbestand,
      schiessaufsicht: [...(datenbestand.schiessaufsicht ?? []).filter((entry) => entry.schuetzeId !== schuetzeId), eintrag]
    });
  }

  listRecentSchuetzen(limit = 20): GespeicherterSchuetze[] {
    return this.listSchuetzen().slice(0, limit);
  }

  saveSchuetze(name: string): GespeicherterSchuetze | null {
    const trimmedName = name.trim();
    if (!trimmedName) {
      return null;
    }

    const datenbestand = this.read();
    const key = normalizeNameKey(trimmedName);
    const current = (datenbestand.schuetzen ?? []).find((schuetze) => normalizeNameKey(schuetze.name) === key);
    const schuetze: GespeicherterSchuetze = {
      id: current?.id ?? createSchuetzeId(trimmedName),
      name: trimmedName,
      gaststatus: current?.gaststatus ?? false,
      zuletztVerwendet: current?.zuletztVerwendet ?? new Date().toISOString()
    };

    this.write({
      ...datenbestand,
      schuetzen: sortSchuetzen([...(datenbestand.schuetzen ?? []).filter((entry) => normalizeNameKey(entry.name) !== key), schuetze])
    });

    return schuetze;
  }

  hasPreise(): boolean {
    const raw = localStorage.getItem(this.key);
    if (!raw) {
      return false;
    }

    try {
      const parsed = JSON.parse(raw) as Datenbestand;
      return isPreise(parsed.preise);
    } catch {
      return false;
    }
  }

  savePreise(preise: RundenPreise): void {
    this.write({ ...this.read(), preise: normalizePreise(preise) });
  }

  get(id: string): Runde | undefined {
    return this.read().runden.find((runde) => runde.id === id);
  }

  save(runde: Runde): void {
    const datenbestand = this.read();
    const existingIndex = datenbestand.runden.findIndex((existing) => existing.id === runde.id);
    const rundeWithTimestamp = { ...runde, zuletztBearbeitet: toLocalIsoString(new Date()) };
    const runden =
      existingIndex >= 0
        ? datenbestand.runden.map((existing) => (existing.id === runde.id ? rundeWithTimestamp : existing))
        : [...datenbestand.runden, rundeWithTimestamp];

    this.write({
      ...datenbestand,
      runden,
      schuetzen: shouldSyncSchuetzen(rundeWithTimestamp) ? upsertSchuetzen(datenbestand.schuetzen ?? [], rundeWithTimestamp) : (datenbestand.schuetzen ?? [])
    });
  }

  softDelete(id: string): void {
    const runde = this.get(id);
    if (runde) {
      this.save({ ...runde, geloescht: true });
    }
  }

  restore(id: string): void {
    const runde = this.get(id);
    if (runde) {
      this.save({ ...runde, geloescht: false });
    }
  }

  deletePermanent(id: string): void {
    const datenbestand = this.read();
    this.write({ ...datenbestand, runden: datenbestand.runden.filter((runde) => runde.id !== id) });
  }

  deleteSchuetze(id: string): void {
    const datenbestand = this.read();
    this.write({ ...datenbestand, schuetzen: (datenbestand.schuetzen ?? []).filter((schuetze) => schuetze.id !== id) });
  }

  updateSchuetze(id: string, name: string): void {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Name darf nicht leer sein.");
    }

    const datenbestand = this.read();
    const schuetzen = datenbestand.schuetzen ?? [];
    const targetIndex = schuetzen.findIndex((schuetze) => schuetze.id === id);
    if (targetIndex < 0) {
      throw new Error("Schuetze nicht gefunden.");
    }

    const newKey = normalizeNameKey(trimmedName);
    const duplicate = schuetzen.find((schuetze) => schuetze.id !== id && normalizeNameKey(schuetze.name) === newKey);
    if (duplicate) {
      throw new Error(`Ein Schuetze mit dem Namen "${trimmedName}" existiert bereits.`);
    }

    const updated = { ...schuetzen[targetIndex], name: trimmedName };
    this.write({
      ...datenbestand,
      schuetzen: sortSchuetzen([...schuetzen.slice(0, targetIndex), updated, ...schuetzen.slice(targetIndex + 1)])
    });
  }

  updateSchuetzeGaststatus(id: string, gaststatus: boolean): void {
    const datenbestand = this.read();
    const schuetzen = datenbestand.schuetzen ?? [];
    const targetIndex = schuetzen.findIndex((schuetze) => schuetze.id === id);
    if (targetIndex < 0) {
      throw new Error("Schuetze nicht gefunden.");
    }

    const updated = { ...schuetzen[targetIndex], gaststatus };
    this.write({
      ...datenbestand,
      schuetzen: sortSchuetzen([...schuetzen.slice(0, targetIndex), updated, ...schuetzen.slice(targetIndex + 1)])
    });
  }

  removeSchuetze(id: string): void {
    const datenbestand = this.read();
    const schuetzen = datenbestand.schuetzen ?? [];
    if (!schuetzen.some((schuetze) => schuetze.id === id)) {
      throw new Error("Schuetze nicht gefunden.");
    }

    this.write({ ...datenbestand, schuetzen: schuetzen.filter((schuetze) => schuetze.id !== id) });
  }

  replace(datenbestand: Datenbestand): void {
    this.write(datenbestand);
  }

  replaceSynced(datenbestand: Datenbestand): void {
    this.write(datenbestand, false);
  }

  export(): Datenbestand {
    return this.read();
  }

  newestTimestamp(): string | null {
    const datenbestand = this.read();
    return newestTimestamp(datenbestand);
  }

  private read(): Datenbestand {
    const raw = localStorage.getItem(this.key);
    if (!raw) {
      return { runden: [], schuetzen: [], preise: { ...DEFAULT_PREISE } };
    }

    try {
      const parsed = JSON.parse(raw) as Datenbestand;
      const runden = Array.isArray(parsed.runden)
        ? parsed.runden.map((runde) => ({
            ...runde,
            rotte: runde.rotte.map((schuetze) => ({
              ...schuetze,
              kostenlos: schuetze.kostenlos ?? false
            }))
          }))
        : [];
      const schuetzen = normalizeSchuetzen(parsed.schuetzen, runden);
      return {
        runden,
        schuetzen,
        schiessaufsicht: normalizeSchiessaufsicht(parsed.schiessaufsicht),
        preise: normalizePreise(parsed.preise)
      };
    } catch {
      return { runden: [], schuetzen: [], preise: { ...DEFAULT_PREISE } };
    }
  }

  private write(datenbestand: Datenbestand, pending = true): void {
    localStorage.setItem(this.key, JSON.stringify(datenbestand));
    if (pending) {
      markPending();
    }
  }
}

export function newestTimestamp(datenbestand: Datenbestand): string | null {
  const timestamps: string[] = [];
  if (datenbestand.zuletztBearbeitet) {
    timestamps.push(datenbestand.zuletztBearbeitet);
  }
  for (const runde of datenbestand.runden) {
    if (runde.zuletztBearbeitet) {
      timestamps.push(runde.zuletztBearbeitet);
    }
  }
  if (timestamps.length === 0) {
    return null;
  }
  return timestamps.sort((a, b) => b.localeCompare(a))[0];
}

function toLocalIsoString(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const offsetHours = Math.floor(Math.abs(offset) / 60);
  const offsetMinutes = Math.abs(offset) % 60;
  const sign = offset >= 0 ? "+" : "-";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(offsetHours)}:${pad(offsetMinutes)}`;
}

function normalizePreise(value: unknown): RundenPreise {
  if (isPreise(value)) {
    return {
      mitgliedCent: Math.max(0, Math.round((value as RundenPreise).mitgliedCent)),
      gastCent: Math.max(0, Math.round((value as RundenPreise).gastCent))
    };
  }

  return { ...DEFAULT_PREISE };
}

function isPreise(value: unknown): value is RundenPreise {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as RundenPreise).mitgliedCent === "number" &&
    typeof (value as RundenPreise).gastCent === "number"
  );
}

function isSchiessaufsichtEintrag(value: unknown): value is SchiessaufsichtEintrag {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SchiessaufsichtEintrag).schuetzeId === "string" &&
    typeof (value as SchiessaufsichtEintrag).aktiv === "boolean" &&
    typeof (value as SchiessaufsichtEintrag).geaendert === "string"
  );
}

function normalizeSchiessaufsicht(value: unknown): SchiessaufsichtEintrag[] {
  return Array.isArray(value) ? value.filter(isSchiessaufsichtEintrag) : [];
}

function shouldSyncSchuetzen(runde: Runde): boolean {
  return runde.gesperrt === true || isVollstaendigeRunde(runde);
}

function normalizeSchuetzen(value: unknown, runden: Runde[]): GespeicherterSchuetze[] {
  if (Array.isArray(value)) {
    const normalized = value
      .filter(isStoredSchuetzeLike)
      .map((schuetze) => ({
        id: schuetze.id,
        name: schuetze.name.trim(),
        gaststatus: "gaststatus" in schuetze && typeof schuetze.gaststatus === "boolean" ? schuetze.gaststatus : false,
        zuletztVerwendet: schuetze.zuletztVerwendet
      }))
      .filter((schuetze) => schuetze.name.length > 0);

    return mergeDuplicateSchuetzen(normalized);
  }

  return migrateSchuetzenFromRunden(runden);
}

function isStoredSchuetzeLike(value: unknown): value is GespeicherterSchuetze | Omit<GespeicherterSchuetze, "gaststatus"> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as GespeicherterSchuetze).id === "string" &&
    typeof (value as GespeicherterSchuetze).name === "string" &&
    ((value as Partial<GespeicherterSchuetze>).gaststatus === undefined || typeof (value as GespeicherterSchuetze).gaststatus === "boolean") &&
    typeof (value as GespeicherterSchuetze).zuletztVerwendet === "string"
  );
}

function upsertSchuetzen(existing: GespeicherterSchuetze[], runde: Runde): GespeicherterSchuetze[] {
  const byName = new Map(existing.map((schuetze) => [normalizeNameKey(schuetze.name), schuetze]));

  for (const schuetze of runde.rotte) {
    const name = schuetze.name.trim();
    if (!name) {
      continue;
    }

    const key = normalizeNameKey(name);
    const current = byName.get(key);
    byName.set(key, {
      id: current?.id ?? createSchuetzeId(name),
      name,
      gaststatus: Boolean(current?.gaststatus || schuetze.gaststatus),
      zuletztVerwendet: runde.rundenzeit
    });
  }

  return sortSchuetzen(Array.from(byName.values()));
}

function migrateSchuetzenFromRunden(runden: Runde[]): GespeicherterSchuetze[] {
  return runden.reduce<GespeicherterSchuetze[]>((schuetzen, runde) => upsertSchuetzen(schuetzen, runde), []);
}

function mergeDuplicateSchuetzen(schuetzen: GespeicherterSchuetze[]): GespeicherterSchuetze[] {
  const byName = new Map<string, GespeicherterSchuetze>();

  for (const schuetze of schuetzen) {
    const key = normalizeNameKey(schuetze.name);
    const current = byName.get(key);
    if (!current || current.zuletztVerwendet.localeCompare(schuetze.zuletztVerwendet) < 0) {
      byName.set(key, schuetze);
    }
  }

  return sortSchuetzen(Array.from(byName.values()));
}

function sortSchuetzen(schuetzen: GespeicherterSchuetze[]): GespeicherterSchuetze[] {
  return [...schuetzen].sort((a, b) => b.zuletztVerwendet.localeCompare(a.zuletztVerwendet) || a.name.localeCompare(b.name));
}

function normalizeNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

function createSchuetzeId(name: string): string {
  return `schuetze:${encodeURIComponent(normalizeNameKey(name))}`;
}
