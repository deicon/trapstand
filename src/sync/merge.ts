import type { Datenbestand, GespeicherterSchuetze, Runde, SchiessaufsichtEintrag } from "../domain/model";

export function mergeDatenbestand(local: Datenbestand, cloud: Datenbestand | null): Datenbestand {
  if (!cloud) {
    return local;
  }

  return {
    runden: mergeRunden(local.runden, cloud.runden),
    schuetzen: mergeSchuetzen(local.schuetzen ?? [], cloud.schuetzen ?? []),
    schiessaufsicht: mergeSchiessaufsicht(local.schiessaufsicht ?? [], cloud.schiessaufsicht ?? []),
    preise: local.preise ?? cloud.preise,
    zuletztBearbeitet: newestDefined(local.zuletztBearbeitet, cloud.zuletztBearbeitet)
  };
}

function mergeRunden(local: Runde[], cloud: Runde[]): Runde[] {
  const byId = new Map<string, Runde>();

  for (const runde of cloud) {
    byId.set(runde.id, runde);
  }

  for (const runde of local) {
    const existing = byId.get(runde.id);
    byId.set(runde.id, newerRunde(runde, existing));
  }

  return Array.from(byId.values()).sort((a, b) => b.rundenzeit.localeCompare(a.rundenzeit));
}

function newerRunde(candidate: Runde, existing: Runde | undefined): Runde {
  if (!existing) {
    return candidate;
  }

  const candidateTimestamp = candidate.zuletztBearbeitet ?? "";
  const existingTimestamp = existing.zuletztBearbeitet ?? "";
  return candidateTimestamp.localeCompare(existingTimestamp) >= 0 ? candidate : existing;
}

function mergeSchuetzen(local: GespeicherterSchuetze[], cloud: GespeicherterSchuetze[]): GespeicherterSchuetze[] {
  const byName = new Map<string, GespeicherterSchuetze>();

  for (const schuetze of [...cloud, ...local]) {
    const key = schuetze.name.trim().toLocaleLowerCase();
    const existing = byName.get(key);
    if (!existing || schuetze.zuletztVerwendet.localeCompare(existing.zuletztVerwendet) >= 0) {
      byName.set(key, schuetze);
    }
  }

  return Array.from(byName.values()).sort((a, b) => b.zuletztVerwendet.localeCompare(a.zuletztVerwendet) || a.name.localeCompare(b.name));
}

function mergeSchiessaufsicht(local: SchiessaufsichtEintrag[], cloud: SchiessaufsichtEintrag[]): SchiessaufsichtEintrag[] {
  const bySchuetze = new Map<string, SchiessaufsichtEintrag>();

  for (const eintrag of [...cloud, ...local]) {
    const existing = bySchuetze.get(eintrag.schuetzeId);
    if (!existing || eintrag.geaendert.localeCompare(existing.geaendert) >= 0) {
      bySchuetze.set(eintrag.schuetzeId, eintrag);
    }
  }

  return Array.from(bySchuetze.values());
}

function newestDefined(local: string | undefined, cloud: string | undefined): string | undefined {
  if (!local) return cloud;
  if (!cloud) return local;
  return local.localeCompare(cloud) >= 0 ? local : cloud;
}
