// Baut das Interaktionsmodell (de-DE) des Alexa-Skills „Blankmann“ (0.3.54, Vorrat erfassen/ansagen 0.3.61, Einkaufsliste 0.3.62,
// 0.3.66: „ist alle/aufgebraucht“, Löschen, von der Einkaufsliste streichen, mehr Satzformen, Sätze mit „dass“).
// Aufruf: node --experimental-strip-types scripts/build-alexa-model.ts → alexa/interaction-model-de-DE.json
// Die Datei wird in der Alexa-Entwicklerkonsole unter „Interaktionsmodell → JSON-Editor“ eingefügt.
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const lines = readFileSync(new URL('alexa/lebensmittel.txt', root), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
const clean = (value: string) => value.replace(/[^\p{L}\p{N} '.]+/gu, ' ').replace(/\s+/g, ' ').trim()
const seen = new Set<string>()
const foods = lines.map(line => {
  const [name, ...synonyms] = line.split('|').map(clean).filter(Boolean)
  const syn = synonyms.filter(s => !seen.has(s.toLowerCase()) && s.toLowerCase() !== name.toLowerCase())
  seen.add(name.toLowerCase()); syn.forEach(s => seen.add(s.toLowerCase()))
  // Ohne ID: Amazon lehnt Leerzeichen darin ab („Crème fraîche“), und der Code liest den Namen.
  return { name: { value: name, ...(syn.length ? { synonyms: syn } : {}) } }
}).filter((value, index, all) => all.findIndex(v => v.name.value.toLowerCase() === value.name.value.toLowerCase()) === index)

const units: [string, string, string[]][] = [
  ['g', 'Gramm', []], ['kg', 'Kilo', ['Kilogramm', 'Kilos']], ['ml', 'Milliliter', []], ['l', 'Liter', []],
  ['Stk', 'Stück', ['Stücke']], ['Packung', 'Packung', ['Packungen', 'Päckchen', 'Pack']], ['Dose', 'Dose', ['Dosen']],
  ['Becher', 'Becher', []], ['Glas', 'Glas', ['Gläser']], ['Flasche', 'Flasche', ['Flaschen']], ['Bund', 'Bund', []],
  ['EL', 'Esslöffel', []], ['TL', 'Teelöffel', []], ['Scheibe', 'Scheibe', ['Scheiben']], ['Tüte', 'Tüte', ['Tüten']], ['Beutel', 'Beutel', []],
]

const subjects = ['ich habe', 'ich hab', 'wir haben']
const verbs = ['verbraucht', 'verwendet', 'genommen', 'gebraucht', 'benutzt', 'aufgebraucht', 'gegessen', 'verkocht', 'getrunken', 'aufgegessen', 'ausgetrunken', 'rausgenommen', 'weggeworfen', 'verbacken']
const verbrauch = [
  ...subjects.flatMap(s => verbs.flatMap(v => [`${s} {menge} {lebensmittel} ${v}`, `${s} {menge} {einheit} {lebensmittel} ${v}`])),
  ...subjects.flatMap(s => ['verbraucht', 'verwendet', 'genommen', 'gegessen'].map(v => `${s} {lebensmittel} ${v}`)),
  // „Alexa, sag Blankmann, dass ich drei Eier verbraucht habe“ (Verb am Ende)
  ...['verbraucht', 'verwendet', 'genommen', 'gegessen', 'getrunken'].flatMap(v => [`ich {menge} {lebensmittel} ${v} habe`, `ich {menge} {einheit} {lebensmittel} ${v} habe`, `wir {menge} {lebensmittel} ${v} haben`, `wir {menge} {einheit} {lebensmittel} ${v} haben`]),
  '{menge} {lebensmittel} weg', '{menge} {einheit} {lebensmittel} weg', 'nimm {menge} {lebensmittel} weg', 'nimm {menge} {einheit} {lebensmittel} weg',
  'zieh {menge} {lebensmittel} aus dem vorrat ab', 'zieh {menge} {einheit} {lebensmittel} aus dem vorrat ab',
  'ich nehme {menge} {lebensmittel}', 'ich nehme {menge} {einheit} {lebensmittel}',
  'verbrauch {menge} {lebensmittel}', 'verbrauch {menge} {einheit} {lebensmittel}', '{menge} {lebensmittel} abziehen', '{menge} {einheit} {lebensmittel} abziehen',
  ...verbs.flatMap(v => [`{menge} {lebensmittel} ${v}`, `{menge} {einheit} {lebensmittel} ${v}`]),
  'zieh {menge} {lebensmittel} ab', 'zieh {menge} {einheit} {lebensmittel} ab', 'zieh {menge} {lebensmittel} vom vorrat ab', 'zieh {menge} {einheit} {lebensmittel} vom vorrat ab',
  'minus {menge} {lebensmittel}', 'minus {menge} {einheit} {lebensmittel}', '{lebensmittel} minus {menge}', '{lebensmittel} minus {menge} {einheit}',
  'nimm {menge} {lebensmittel} raus', 'nimm {menge} {einheit} {lebensmittel} raus', 'ich möchte {menge} {lebensmittel} abziehen', 'ich möchte {menge} {einheit} {lebensmittel} abziehen',
]
const articles = ['ein', 'eine', 'einen']
const eins = [
  ...subjects.flatMap(s => articles.flatMap(a => ['verbraucht', 'verwendet', 'genommen', 'gebraucht', 'benutzt', 'gegessen'].map(v => `${s} ${a} {lebensmittel} ${v}`))),
  ...subjects.flatMap(s => ['eine', 'einen', 'ein'].flatMap(a => ['verbraucht', 'verwendet', 'aufgebraucht'].map(v => `${s} ${a} {einheit} {lebensmittel} ${v}`))),
  ...articles.flatMap(a => [`${a} {lebensmittel} verbraucht`, `${a} {einheit} {lebensmittel} verbraucht`]),
  ...subjects.flatMap(s => articles.flatMap(a => ['getrunken', 'aufgegessen', 'rausgenommen', 'weggeworfen'].map(v => `${s} ${a} {lebensmittel} ${v}`))),
  ...articles.flatMap(a => ['verbraucht', 'verwendet', 'genommen', 'gegessen'].flatMap(v => [`ich ${a} {lebensmittel} ${v} habe`, `ich ${a} {einheit} {lebensmittel} ${v} habe`])),
  ...articles.flatMap(a => [`nimm ${a} {lebensmittel} weg`, `nimm ${a} {einheit} {lebensmittel} weg`, `zieh ${a} {lebensmittel} ab`, `zieh ${a} {einheit} {lebensmittel} ab`]),
]
const bestand = [
  'wie viel {lebensmittel} habe ich noch', 'wie viele {lebensmittel} habe ich noch', 'wie viel {lebensmittel} hab ich noch', 'wie viele {lebensmittel} hab ich noch',
  'wie viel {lebensmittel} haben wir noch', 'wie viele {lebensmittel} haben wir noch', 'wie viel {lebensmittel} ist noch da', 'wie viele {lebensmittel} sind noch da',
  'haben wir noch {lebensmittel}', 'habe ich noch {lebensmittel}', 'hab ich noch {lebensmittel}', 'ist noch {lebensmittel} da', 'sind noch {lebensmittel} da',
  'was ist noch an {lebensmittel} da', 'was haben wir noch an {lebensmittel}', 'wie viel {lebensmittel} ist im vorrat', 'wie viele {lebensmittel} sind im vorrat',
]
const rueckgaengig = ['rückgängig', 'mach das rückgängig', 'mach es rückgängig', 'das rückgängig machen', 'nimm das zurück', 'das war falsch', 'letzte änderung rückgängig', 'letzte änderung zurücknehmen', 'das stimmt nicht', 'stopp das war falsch', 'mach die letzte änderung rückgängig']
const menge = ['{menge}', '{menge} {einheit}', 'nur {menge}', 'nur {menge} {einheit}', 'es waren {menge}', 'es waren {menge} {einheit}', 'ungefähr {menge}', 'ungefähr {menge} {einheit}']
const lebensmittel = ['{lebensmittel}', 'die {lebensmittel}', 'den {lebensmittel}', 'das {lebensmittel}', 'ich meine {lebensmittel}', 'ich meine die {lebensmittel}', 'ich meine den {lebensmittel}', 'ich meine das {lebensmittel}']

// ---------------------------------------------------------------- Vorrat erfassen und ansagen (0.3.61)
const angabe = ['{menge} {lebensmittel}', '{menge} {einheit} {lebensmittel}']
const angabeEins = articles.flatMap(a => [`${a} {lebensmittel}`, `${a} {einheit} {lebensmittel}`])
// {M} = Mengenteil: einmal mit Zahl (HinzufuegenIntent), einmal mit „ein/eine“ (HinzufuegenEinsIntent)
const hinzuSaetze = [
  'leg {M} in den vorrat', 'leg {M} in den {lagerort}', 'leg {M} ins {lagerort}', 'füge {M} hinzu', 'trag {M} ein', 'pack {M} dazu',
  'ich habe {M} gekauft', 'ich hab {M} gekauft', 'wir haben {M} gekauft', 'ich habe {M} eingekauft', 'wir haben {M} eingekauft',
  'ich habe {M} da', 'wir haben {M} da', 'ich habe {M} im vorrat', 'wir haben {M} im vorrat', 'ich habe {M} zu hause', 'ich habe {M} im {lagerort}',
  'neu im vorrat {M}', '{M} dazu', '{M} hinzufügen', '{M} in den {lagerort}', '{M} ins {lagerort}',
  // 0.3.66: mehr Satzformen
  'füge {M} zum vorrat hinzu', 'füg {M} zum vorrat hinzu', 'füg {M} hinzu', 'füge {M} dem vorrat hinzu', 'pack {M} in den vorrat', 'pack {M} in den {lagerort}', 'pack {M} ins {lagerort}', 'pack {M} in die {lagerort}',
  'leg {M} in die {lagerort}', 'stell {M} in den {lagerort}', 'stell {M} ins {lagerort}', 'stell {M} in die {lagerort}', 'tu {M} in den {lagerort}', 'tu {M} ins {lagerort}',
  'trag {M} in den vorrat ein', 'trag {M} im vorrat ein', 'nimm {M} in den vorrat auf', 'buch {M} ein', 'speicher {M}',
  '{M} gekauft', '{M} eingekauft', '{M} in den vorrat', '{M} zum vorrat', '{M} zum vorrat hinzufügen', '{M} in den vorrat legen', '{M} eintragen', '{M} in die {lagerort}',
  'ich hab {M} eingekauft', 'ich habe {M} mitgebracht', 'ich habe {M} neu gekauft', 'ich habe {M} bekommen', 'wir haben {M} bekommen', 'wir haben jetzt {M}', 'ich habe jetzt {M}',
  'ich {M} gekauft habe', 'wir {M} gekauft haben', 'ich {M} eingekauft habe', 'ich {M} mitgebracht habe',
  'plus {M}', '{M} plus',
]
const hinzu = hinzuSaetze.flatMap(s => ['{menge} {lebensmittel}', '{menge} {einheit} {lebensmittel}', '{lebensmittel}'].map(m => s.replace('{M}', m)))
const hinzuEins = hinzuSaetze.flatMap(s => articles.flatMap(a => [`${a} {lebensmittel}`, `${a} {einheit} {lebensmittel}`].map(m => s.replace('{M}', m))))
const erfassen = ['vorrat erfassen', 'ich will meinen vorrat erfassen', 'ich möchte meinen vorrat erfassen', 'ich will meinen vorrat eintragen', 'vorrat eintragen', 'inventur', 'wir machen inventur', 'ich möchte etwas eintragen', 'etwas eintragen', 'ich will etwas hinzufügen', 'etwas hinzufügen', 'ich möchte etwas anlegen', 'neues lebensmittel anlegen', 'ich habe eingekauft', 'ich war einkaufen', 'einkauf eintragen']
const ansage = [
  'was habe ich im vorrat', 'was haben wir im vorrat', 'was ist im vorrat', 'was habe ich da', 'was haben wir da', 'was ist alles da', 'was habe ich zu hause', 'lies meinen vorrat vor', 'sag mir meinen vorrat', 'was für einen vorrat habe ich',
  'was ist im {lagerort}', 'was habe ich im {lagerort}', 'was haben wir im {lagerort}', 'was liegt im {lagerort}', 'was ist in der {lagerort}', 'lies den {lagerort} vor',
]
const lagerort = ['{lagerort}', 'in den {lagerort}', 'ins {lagerort}', 'in die {lagerort}', 'in der {lagerort}', 'im {lagerort}']
const kategorie = ['{kategorie}', 'kategorie {kategorie}', 'unter {kategorie}', 'zu {kategorie}', 'bei {kategorie}', 'nimm {kategorie}']
const datum = ['{datum}', 'bis {datum}', 'bis zum {datum}', 'am {datum}', 'haltbar bis {datum}', 'mindestens haltbar bis {datum}', 'hält bis {datum}', 'läuft am {datum} ab']
const tage = ['in {menge} tagen', '{menge} tage', 'noch {menge} tage', 'hält {menge} tage', 'hält noch {menge} tage']
const wochen = ['in {menge} wochen', '{menge} wochen', 'noch {menge} wochen', 'hält {menge} wochen', 'hält noch {menge} wochen']
const ohne = ['ohne', 'ohne datum', 'kein datum', 'ohne haltbarkeit', 'weiß ich nicht', 'keine ahnung', 'überspringen', 'egal', 'unbegrenzt']
const neu = ['neu', 'neu anlegen', 'leg es neu an', 'als neues anlegen']
const mengeEins = ['ein {einheit}', 'eine {einheit}', 'einen {einheit}', 'nur ein {einheit}', 'nur eine {einheit}']
// ---------------------------------------------------------------- Aufgebraucht und Löschen (0.3.66)
// „Die Milch ist alle“ = alles verbraucht (Bestand auf null, dann Löschfrage). „Lösch die Milch“ = Eintrag löschen (mit Sicherheitsabfrage).
const det = ['', 'die ', 'der ', 'das ', 'den ', 'unsere ', 'unser ', 'meine ', 'mein ']
const leer = ['alle', 'leer', 'aufgebraucht', 'weg', 'aus', 'verbraucht', 'ausgegangen', 'zu ende', 'nicht mehr da', 'aufgegessen', 'ausgetrunken', 'verdorben', 'schlecht', 'abgelaufen', 'hinüber']
const aufgebraucht = [
  ...det.flatMap(d => leer.flatMap(w => [`${d}{lebensmittel} ist ${w}`, `${d}{lebensmittel} sind ${w}`])),
  ...det.flatMap(d => ['alle', 'leer', 'aufgebraucht', 'weg', 'verbraucht'].map(w => `${d}{lebensmittel} ${w}`)),
  ...['alle', 'leer', 'aufgebraucht', 'weg', 'aus', 'verbraucht', 'zu ende', 'nicht mehr da'].flatMap(w => [`dass die {lebensmittel} ${w} ist`, `dass der {lebensmittel} ${w} ist`, `dass das {lebensmittel} ${w} ist`, `dass die {lebensmittel} ${w} sind`, `dass {lebensmittel} ${w} ist`, `dass {lebensmittel} ${w} sind`]),
  ...subjects.flatMap(s => ['keine', 'keinen', 'kein'].flatMap(k => [`${s} ${k} {lebensmittel} mehr`])),
  'keine {lebensmittel} mehr', 'keinen {lebensmittel} mehr', 'kein {lebensmittel} mehr', 'es ist kein {lebensmittel} mehr da', 'es ist keine {lebensmittel} mehr da', 'es sind keine {lebensmittel} mehr da',
  ...['ich habe', 'ich hab', 'wir haben'].flatMap(s => det.slice(1, 5).flatMap(d => ['aufgebraucht', 'leer gemacht', 'aufgegessen', 'ausgetrunken', 'komplett verbraucht', 'alle gemacht', 'weggeworfen'].map(v => `${s} ${d}{lebensmittel} ${v}`))),
  ...['aufgebraucht', 'leer gemacht', 'aufgegessen', 'ausgetrunken', 'komplett verbraucht', 'weggeworfen'].flatMap(v => [`ich habe {lebensmittel} ${v}`, `wir haben {lebensmittel} ${v}`, `ich hab {lebensmittel} ${v}`]),
  'uns ist die {lebensmittel} ausgegangen', 'uns ist der {lebensmittel} ausgegangen', 'uns sind die {lebensmittel} ausgegangen', 'mir ist die {lebensmittel} ausgegangen', 'mir ist der {lebensmittel} ausgegangen', 'mir sind die {lebensmittel} ausgegangen',
  'alles von {lebensmittel} verbraucht', 'alle {lebensmittel} verbraucht', 'den ganzen {lebensmittel} verbraucht', 'die ganze {lebensmittel} verbraucht', 'das ganze {lebensmittel} verbraucht',
  'setz {lebensmittel} auf null', 'setze {lebensmittel} auf null', '{lebensmittel} auf null', '{lebensmittel} auf null setzen',
]
const loeschVerben = ['lösch', 'lösche', 'entferne', 'entfern', 'streich', 'streiche', 'nimm', 'wirf', 'schmeiß']
const loeschen = [
  ...loeschVerben.flatMap(v => det.slice(0, 5).flatMap(d => [`${v} ${d}{lebensmittel} aus dem vorrat`])),
  ...['lösch', 'lösche', 'entferne', 'entfern'].flatMap(v => det.slice(0, 5).map(d => `${v} ${d}{lebensmittel}`)),
  ...['wirf', 'schmeiß'].flatMap(v => det.slice(0, 5).map(d => `${v} ${d}{lebensmittel} raus`)),
  ...det.slice(0, 5).flatMap(d => [`${d}{lebensmittel} löschen`, `${d}{lebensmittel} entfernen`, `${d}{lebensmittel} aus dem vorrat löschen`, `${d}{lebensmittel} aus dem vorrat entfernen`, `${d}{lebensmittel} aus dem vorrat nehmen`, `${d}{lebensmittel} rauslöschen`]),
  'ich möchte {lebensmittel} löschen', 'ich will {lebensmittel} löschen', 'ich möchte {lebensmittel} entfernen', 'kannst du {lebensmittel} löschen', 'bitte {lebensmittel} löschen',
  'dass du {lebensmittel} löschen sollst', 'lösch den eintrag {lebensmittel}', 'lösche den eintrag {lebensmittel}', 'eintrag {lebensmittel} löschen',
]
// ---------------------------------------------------------------- Einkaufsliste (0.3.62)
const einkaufSaetze = [
  'setz {M} auf die einkaufsliste', 'setze {M} auf die einkaufsliste', 'setz {M} auf den einkaufszettel', 'schreib {M} auf die einkaufsliste', 'schreibe {M} auf die einkaufsliste', 'schreib {M} auf den einkaufszettel',
  'pack {M} auf die einkaufsliste', 'leg {M} auf die einkaufsliste', 'trag {M} auf der einkaufsliste ein', 'füge {M} zur einkaufsliste hinzu', 'füge {M} der einkaufsliste hinzu',
  '{M} auf die einkaufsliste', '{M} auf den einkaufszettel', '{M} zur einkaufsliste', 'auf die einkaufsliste {M}', 'wir müssen {M} kaufen', 'ich muss {M} kaufen', 'wir brauchen noch {M}', 'ich brauche noch {M}',
]
const einkauf = einkaufSaetze.flatMap(s => ['{menge} {lebensmittel}', '{menge} {einheit} {lebensmittel}', '{lebensmittel}'].map(m => s.replace('{M}', m)))
const einkaufEins = einkaufSaetze.flatMap(s => articles.flatMap(a => [`${a} {lebensmittel}`, `${a} {einheit} {lebensmittel}`].map(m => s.replace('{M}', m))))
const vonListe = ['von der einkaufsliste', 'von der liste', 'vom einkaufszettel', 'aus der einkaufsliste']
const einkaufLoeschen = [
  ...['lösch', 'lösche', 'streich', 'streiche', 'entferne', 'entfern', 'nimm', 'hol'].flatMap(v => det.slice(0, 5).flatMap(d => vonListe.map(l => `${v} ${d}{lebensmittel} ${l}`))),
  ...det.slice(0, 5).flatMap(d => vonListe.flatMap(l => [`${d}{lebensmittel} ${l} löschen`, `${d}{lebensmittel} ${l} streichen`, `${d}{lebensmittel} ${l} nehmen`, `${d}{lebensmittel} ${l} entfernen`])),
  '{lebensmittel} brauchen wir nicht mehr', '{lebensmittel} brauche ich nicht mehr', 'wir brauchen keine {lebensmittel} mehr', 'wir brauchen keinen {lebensmittel} mehr', 'wir brauchen kein {lebensmittel} mehr',
  'ich brauche keine {lebensmittel} mehr', 'ich brauche keinen {lebensmittel} mehr', 'ich brauche kein {lebensmittel} mehr', '{lebensmittel} muss nicht mehr gekauft werden', '{lebensmittel} nicht mehr kaufen',
  '{lebensmittel} streichen', 'streich {lebensmittel}', 'streiche {lebensmittel}', 'streich die {lebensmittel}', 'streich den {lebensmittel}', 'streich das {lebensmittel}',
]
const einkaufStart = ['einkaufsliste', 'einkaufszettel', 'auf die einkaufsliste', 'etwas auf die einkaufsliste', 'ich will etwas auf die einkaufsliste setzen', 'ich möchte etwas auf die einkaufsliste setzen', 'setz etwas auf die einkaufsliste', 'einkaufsliste ergänzen']
const orte: [string, string[]][] = [
  ['Kühlschrank', ['Kühli']], ['Gefrierfach', ['Gefrierschrank', 'Tiefkühlfach', 'Tiefkühlschrank', 'Gefriertruhe', 'Truhe', 'Tiefkühler', 'Froster', 'Eisfach']],
  ['Vorratsschrank', ['Schrank', 'Speisekammer', 'Regal', 'Vorratsregal']], ['Keller', ['Vorratskeller']],
]
const kategorien: [string, string[]][] = [
  ['Gemüse', []], ['Obst', ['Früchte']], ['Kräuter und Gewürze', ['Gewürze', 'Kräuter']], ['Fleisch und Fisch', ['Fleisch', 'Fisch', 'Wurst']],
  ['Milchprodukte und Eier', ['Milchprodukte', 'Molkerei']], ['Getreide und Backwaren', ['Getreide', 'Backwaren', 'Brot', 'Nudeln']],
  ['Hülsenfrüchte und Konserven', ['Konserven', 'Hülsenfrüchte', 'Dosen']], ['Öle und Saucen', ['Öle', 'Öl', 'Saucen', 'Soßen']],
  ['Nüsse und Saaten', ['Nüsse', 'Saaten']], ['Backen und Süßes', ['Backen', 'Süßes', 'Süßigkeiten']], ['Snacks', ['Knabbersachen']],
  ['Getränke', []], ['Tiefkühl', ['Tiefkühlware']], ['Sonstiges', ['Anderes']],
]
const values = (list: [string, string[]][]) => list.map(([value, synonyms]) => ({ name: { value, ...(synonyms.length ? { synonyms } : {}) } }))

const slot = (name: string, type: string) => ({ name, type })
const amountSlots = [slot('menge', 'AMAZON.NUMBER'), slot('einheit', 'EINHEIT'), slot('lebensmittel', 'LEBENSMITTEL')]
const oneSlots = [slot('einheit', 'EINHEIT'), slot('lebensmittel', 'LEBENSMITTEL')]
const model = {
  interactionModel: {
    languageModel: {
      invocationName: 'blankmann',
      intents: [
        { name: 'AMAZON.CancelIntent', samples: [] },
        { name: 'AMAZON.HelpIntent', samples: ['was kann ich sagen', 'hilfe'] },
        { name: 'AMAZON.StopIntent', samples: ['fertig', 'das wars', 'das war alles', 'nichts mehr'] },
        { name: 'AMAZON.NavigateHomeIntent', samples: [] },
        { name: 'AMAZON.FallbackIntent', samples: [] },
        { name: 'AMAZON.YesIntent', samples: [] },
        { name: 'AMAZON.NoIntent', samples: [] },
        { name: 'AMAZON.NextIntent', samples: ['weiter', 'mehr'] },
        { name: 'VerbrauchIntent', slots: [slot('menge', 'AMAZON.NUMBER'), slot('einheit', 'EINHEIT'), slot('lebensmittel', 'LEBENSMITTEL')], samples: [...new Set(verbrauch)] },
        { name: 'EinsIntent', slots: [slot('einheit', 'EINHEIT'), slot('lebensmittel', 'LEBENSMITTEL')], samples: [...new Set(eins)] },
        { name: 'BestandIntent', slots: [slot('lebensmittel', 'LEBENSMITTEL')], samples: bestand },
        { name: 'RueckgaengigIntent', samples: rueckgaengig },
        { name: 'MengeIntent', slots: [slot('menge', 'AMAZON.NUMBER'), slot('einheit', 'EINHEIT')], samples: menge },
        { name: 'LebensmittelIntent', slots: [slot('lebensmittel', 'LEBENSMITTEL')], samples: lebensmittel },
        { name: 'AngabeIntent', slots: amountSlots, samples: angabe },
        { name: 'AngabeEinsIntent', slots: oneSlots, samples: angabeEins },
        { name: 'HinzufuegenIntent', slots: [...amountSlots, slot('lagerort', 'LAGERORT')], samples: [...new Set(hinzu)] },
        { name: 'HinzufuegenEinsIntent', slots: [...oneSlots, slot('lagerort', 'LAGERORT')], samples: [...new Set(hinzuEins)] },
        { name: 'EinkaufIntent', slots: amountSlots, samples: [...new Set(einkauf)] },
        { name: 'EinkaufEinsIntent', slots: oneSlots, samples: [...new Set(einkaufEins)] },
        { name: 'EinkaufStartIntent', samples: einkaufStart },
        { name: 'EinkaufLoeschenIntent', slots: [slot('lebensmittel', 'LEBENSMITTEL')], samples: [...new Set(einkaufLoeschen)] },
        { name: 'AufgebrauchtIntent', slots: [slot('lebensmittel', 'LEBENSMITTEL')], samples: [...new Set(aufgebraucht)] },
        { name: 'LoeschenIntent', slots: [slot('lebensmittel', 'LEBENSMITTEL')], samples: [...new Set(loeschen)] },
        { name: 'ErfassenIntent', samples: erfassen },
        { name: 'VorratAnsageIntent', slots: [slot('lagerort', 'LAGERORT')], samples: ansage },
        { name: 'LagerortIntent', slots: [slot('lagerort', 'LAGERORT')], samples: lagerort },
        { name: 'KategorieIntent', slots: [slot('kategorie', 'KATEGORIE')], samples: kategorie },
        { name: 'DatumIntent', slots: [slot('datum', 'AMAZON.DATE')], samples: datum },
        { name: 'TageIntent', slots: [slot('menge', 'AMAZON.NUMBER')], samples: tage },
        { name: 'WochenIntent', slots: [slot('menge', 'AMAZON.NUMBER')], samples: wochen },
        { name: 'OhneIntent', samples: ohne },
        { name: 'NeuIntent', samples: neu },
        { name: 'MengeEinsIntent', slots: [slot('einheit', 'EINHEIT')], samples: mengeEins },
      ],
      types: [
        { name: 'LEBENSMITTEL', values: foods },
        { name: 'EINHEIT', values: units.map(([id, value, synonyms]) => ({ id, name: { value, ...(synonyms.length ? { synonyms } : {}) } })) },
        { name: 'LAGERORT', values: values(orte) },
        { name: 'KATEGORIE', values: values(kategorien) },
      ],
    },
  },
}
// Alexa erlaubt dieselbe Beispielsprache nur einmal im ganzen Modell.
const all = model.interactionModel.languageModel.intents.flatMap(i => i.samples)
const dupes = all.filter((s, i) => all.indexOf(s) !== i)
if (dupes.length) { console.error('Doppelte Beispiele: ' + dupes.join(', ')); process.exit(1) }
writeFileSync(new URL('alexa/interaction-model-de-DE.json', root), JSON.stringify(model, null, 2) + '\n')
console.log('alexa/interaction-model-de-DE.json: ' + foods.length + ' Lebensmittel, ' + all.length + ' Beispielsätze')
