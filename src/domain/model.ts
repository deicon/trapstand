export type Taubenstatus = "offen" | "getroffen" | "verfehlt";

export interface Taube {
  nummer: number;
  status: Taubenstatus;
}

export interface Schuetze {
  id: string;
  name: string;
  gaststatus: boolean;
  zahlungsstatus: boolean;
  kostenlos: boolean;
  tauben: Taube[];
}

export interface GespeicherterSchuetze {
  id: string;
  name: string;
  gaststatus: boolean;
  zuletztVerwendet: string;
}

// Eintrag der Schiessaufsicht-Liste. Verweist per schuetzeId auf einen
// gespeicherten Schuetzen. Entfernen setzt aktiv=false (statt zu loeschen),
// damit der Cloud-Sync die Aenderung per "neuester Zeitstempel gewinnt" mergen kann.
export interface SchiessaufsichtEintrag {
  schuetzeId: string;
  aktiv: boolean;
  geaendert: string;
}

export interface RundenPreise {
  mitgliedCent: number;
  gastCent: number;
}

export interface Runde {
  id: string;
  rundenzeit: string;
  schiessleiter: string;
  gesperrt?: boolean;
  sicherheitBestaetigt?: boolean;
  preise?: RundenPreise;
  geloescht?: boolean;
  zuletztBearbeitet?: string;
  rotte: Schuetze[];
}

export interface Datenbestand {
  runden: Runde[];
  schuetzen?: GespeicherterSchuetze[];
  schiessaufsicht?: SchiessaufsichtEintrag[];
  preise?: RundenPreise;
  zuletztBearbeitet?: string;
}

export type RundenStatus = "entwurf" | "vollstaendig" | "gesperrt";
