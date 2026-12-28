import type { Columns, Field, Priority } from './rows'

// What a column of somebody's table is called, in the languages people keep their tables in (pure). A guess: the preview
// shows it, and whoever imports can say otherwise.

/** Names as they are compared: small letters, no accents, nothing in brackets, no marks. */
export const plainName = (x: string): string =>
  x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/[(\uff08\[].*?[)\uff09\]]/g, ' ').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()

/** Each field's names, the likeliest first: where two columns could be one, the name further up has it. */
const NAMES: Record<Field, string> = {
  title: 'title|task name|task|tasks|to do|todo|subject|summary|item|name|content|what|action|activity|titel|aufgabe|betreff|titre|tache|objet|nom|titulo|tarea|asunto|nombre|tarefa|assunto|nome|titolo|attivita|oggetto|taak|onderwerp|naam|uppgift|amne|namn|opgave|emne|navn|oppgave|tytul|zadanie|temat|nazwa|\u6807\u9898|\u4efb\u52a1\u540d\u79f0|\u4efb\u52a1|\u4e3b\u9898|\u540d\u79f0|\u5f85\u529e|\u4e8b\u9879|\u6a19\u984c|\u4efb\u52d9\u540d\u7a31|\u4efb\u52d9|\u4e3b\u65e8|\u540d\u7a31|\u5f85\u8fa6|\u4e8b\u9805|\u30bf\u30a4\u30c8\u30eb|\u30bf\u30b9\u30af|\u4ef6\u540d|\u540d\u524d|\uc81c\ubaa9|\ud560 \uc77c|\uc791\uc5c5|\uc774\ub984|\u043d\u0430\u0437\u0432\u0430\u043d\u0438\u0435|\u0437\u0430\u0434\u0430\u0447\u0430|\u0442\u0435\u043c\u0430',
  notes: 'notes|note|description|details|detail|comment|comments|body|text|memo|content|beschreibung|notiz|notizen|remarques|remarque|commentaire|notas|nota|descripcion|descricao|observacoes|descrizione|omschrijving|notities|beskrivning|anteckningar|noter|notater|opis|notatki|\u5907\u6ce8|\u8bf4\u660e|\u63cf\u8ff0|\u5185\u5bb9|\u5099\u8a3b|\u8aaa\u660e|\u63cf\u8ff0|\u5167\u5bb9|\u30e1\u30e2|\u8aac\u660e|\ub0b4\uc6a9|\uba54\ubaa8|\uc124\uba85|\u043e\u043f\u0438\u0441\u0430\u043d\u0438\u0435|\u0437\u0430\u043c\u0435\u0442\u043a\u0438',
  group: 'project|projects|project name|list|list name|board|ledger|area|folder|folder name|category|categories|bucket|bucket name|projekt|liste|projet|proyecto|lista|projeto|progetto|elenco|lijst|\u9879\u76ee|\u6e05\u5355|\u6e05\u5355\u540d\u79f0|\u5217\u8868|\u5206\u7c7b|\u5c08\u6848|\u6e05\u55ae|\u6e05\u55ae\u540d\u7a31|\u5206\u985e|\u30d7\u30ed\u30b8\u30a7\u30af\u30c8|\u30ea\u30b9\u30c8|\ud504\ub85c\uc81d\ud2b8|\ubaa9\ub85d|\u043f\u0440\u043e\u0435\u043a\u0442|\u0441\u043f\u0438\u0441\u043e\u043a',
  section: 'section|section column|heading|column|column name|stage|group|abschnitt|seccion|secao|sezione|sectie|\u5206\u7ec4|\u5206\u7d44|\u30bb\u30af\u30b7\u30e7\u30f3',
  due: 'due date|due|deadline|due by|due on|date due|end date|finish|finish date|date|when|falligkeitsdatum|fallig|fallig am|frist|termin|datum|date d echeance|echeance|fecha de vencimiento|vencimiento|fecha limite|fecha|data de vencimento|vencimento|prazo|data|scadenza|data di scadenza|vervaldatum|einddatum|forfallodatum|forfallsdato|forfaldsdato|frist|termin|\u622a\u6b62\u65e5\u671f|\u622a\u6b62\u65f6\u95f4|\u5230\u671f\u65e5|\u5230\u671f\u65e5\u671f|\u65e5\u671f|\u622a\u6b62\u6642\u9593|\u671f\u9650|\u671f\u65e5|\u7de0\u5207|\u65e5\u4ed8|\ub9c8\uac10\uc77c|\uae30\ud55c|\ub0a0\uc9dc|\u0441\u0440\u043e\u043a|\u0434\u0430\u0442\u0430',
  dueTime: 'due time|time|uhrzeit|heure|hora|ora|tijd|\u65f6\u95f4|\u6642\u9593|\u6642\u523b|\uc2dc\uac04',
  notBefore: 'not before|start date|start|start on|starts|begin|begin date|defer|defer date|defer until|scheduled|do date|startdatum|beginn|date de debut|debut|fecha de inicio|inicio|data de inicio|data di inizio|inizio|begindatum|startdato|\u5f00\u59cb\u65e5\u671f|\u5f00\u59cb\u65f6\u95f4|\u958b\u59cb\u65e5\u671f|\u958b\u59cb\u6642\u9593|\u958b\u59cb\u65e5|\uc2dc\uc791\uc77c|\u043d\u0430\u0447\u0430\u043b\u043e',
  estimate: 'estimate|estimated time|time estimate|estimated duration|estimate min|estimated minutes|estimated hours|duration|minutes planned|total work|effort|dauer|aufwand|schatzung|duree|duracion|duracao|durata|duur|\u9884\u8ba1\u65f6\u95f4|\u65f6\u957f|\u9810\u4f30\u6642\u9593|\u6642\u9577|\u898b\u7a4d|\u6240\u8981\u6642\u9593|\uc608\uc0c1 \uc2dc\uac04',
  priority: 'priority|importance|important|prioritat|wichtigkeit|priorite|prioridad|prioridade|priorita|prioriteit|prioritet|priorytet|\u4f18\u5148\u7ea7|\u91cd\u8981\u6027|\u512a\u5148\u7d1a|\u512a\u5148\u5ea6|\uc6b0\uc120\uc21c\uc704|\u043f\u0440\u0438\u043e\u0440\u0438\u0442\u0435\u0442',
  upNext: 'up next|rush',
  tags: 'tags|tag|labels|label|contexts|context|schlagworter|etiquettes|etiquetas|marcadores|etichette|\u6807\u7b7e|\u6a19\u7c64|\u30bf\u30b0|\u30e9\u30d9\u30eb|\ud0dc\uadf8|\u0442\u0435\u0433\u0438|\u043c\u0435\u0442\u043a\u0438',
  checklist: 'checklist|checklist items|subtasks|sub tasks|subtask|steps|unteraufgaben|sous taches|subtareas|subtarefas|\u5b50\u4efb\u52a1|\u68c0\u67e5\u4e8b\u9879|\u6e05\u5355\u9879|\u5b50\u4efb\u52d9|\u30b5\u30d6\u30bf\u30b9\u30af|\ud558\uc704 \uc791\uc5c5',
  repeat: 'repeat|recurrence|recurring|repeats|frequency|wiederholung|repetition|recurrencia|repeticao|ripetizione|herhaling|\u91cd\u590d|\u91cd\u8907|\u7e70\u308a\u8fd4\u3057|\ubc18\ubcf5',
  status: 'status|state|done|completed|complete|is completed|finished|checked|progress|% complete|erledigt|abgeschlossen|statut|termine|etat|estado|hecho|completada|completado|concluido|concluida|feito|stato|completato|voltooid|gereed|klar|fardig|ferdig|faerdig|zrobione|\u72b6\u6001|\u5b8c\u6210|\u5df2\u5b8c\u6210|\u662f\u5426\u5b8c\u6210|\u72c0\u614b|\u5b8c\u4e86|\uc0c1\ud0dc|\uc644\ub8cc|\u0441\u0442\u0430\u0442\u0443\u0441|\u0432\u044b\u043f\u043e\u043b\u043d\u0435\u043d\u043e',
  doneAt: 'completed at|completed date|completed time|completed on|completion date|date completed|cleared on|done at|done on|finished at|erledigt am|abgeschlossen am|termine le|fecha de finalizacion|data de conclusao|voltooid op|\u5b8c\u6210\u65f6\u95f4|\u5b8c\u6210\u65e5\u671f|\u5b8c\u6210\u6642\u9593|\u5b8c\u4e86\u65e5|\uc644\ub8cc\uc77c',
  createdAt: 'created at|created|created date|created time|created on|creation date|date created|date added|added|erstellt|erstellt am|cree le|fecha de creacion|criado em|creato il|aangemaakt|\u521b\u5efa\u65f6\u95f4|\u521b\u5efa\u65e5\u671f|\u5efa\u7acb\u6642\u9593|\u4f5c\u6210\u65e5|\uc0dd\uc131\uc77c',
  link: 'link|url|links|web address|lien|enlace|\u94fe\u63a5|\u9023\u7d50|\u30ea\u30f3\u30af|\ub9c1\ud06c',
  key: 'id|task id|taskid|uid|uuid|key|issue key',
  parent: 'parent|parent id|parentid|parent task|parent item',
}
const SPLIT = Object.fromEntries(Object.entries(NAMES).map(([f, names]) => [f, names.split('|')])) as Record<Field, string[]>
/** What is looked for first: a table with "Content" and "Title" has its notes in the first and its titles in the second. */
const ORDER: Field[] = ['title', 'doneAt', 'status', 'createdAt', 'due', 'notBefore', 'group', 'section', 'notes', 'tags', 'priority', 'upNext', 'estimate', 'checklist', 'repeat', 'link', 'key', 'parent', 'dueTime']

/** Which column is which, by their names. */
export function columnsOf(header: string[]): Columns {
  const names = header.map(plainName)
  const out: Columns = {}
  const used = new Set<number>()
  for (const field of ORDER) {
    // A time by itself is one only beside a day.
    if (field === 'dueTime' && out.due === undefined) continue
    for (const name of SPLIT[field]) {
      const at = names.findIndex((n, i) => n === name && !used.has(i))
      if (at < 0) continue
      out[field] = at
      used.add(at)
      break
    }
  }
  return out
}

/** What a bare number in a column of times counts, by what stands in its name: "Duration (hours)". */
export const unitOf = (name: string): 'm' | 'h' | 'd' => (/\b(?:h|hrs?|hours?|stunden|std|heures|horas|ore|uur)\b|\u5c0f\u65f6|\u5c0f\u6642|\u6642\u9593\)/i.test(name) ? 'h' : /\b(?:days?|tage|jours|dias)\b/i.test(name) ? 'd' : 'm')

const DONE = /^(?:done|completed?|finished|closed|resolved|archived|true|yes|y|x|1|100 ?%?|\u2713|\u2714\ufe0f?|\u2705|\u2611\ufe0f?|erledigt|abgeschlossen|fertig|ja|termine|terminee|fait|oui|hecho|completad[oa]|terminad[oa]|si|concluid[oa]|feito|sim|completat[oa]|fatto|voltooid|klaar|gereed|fardig|klar|slutford|avslutad|ferdig|fullfort|faerdig|fuldfort|zrobione|zakonczone|ukonczone|tak|\u5b8c\u6210|\u5df2\u5b8c\u6210|\u662f|\u5b8c\u4e86|\u6e08|\uc644\ub8cc|\uc608|\u0432\u044b\u043f\u043e\u043b\u043d\u0435\u043d\u043e|\u0433\u043e\u0442\u043e\u0432\u043e|\u0434\u0430|cancell?ed|dropped|wont do|won t do|abgebrochen)$/
/** Whether the word in a column of states says that nothing is left to do. */
export const isDone = (word: string): boolean => DONE.test(word.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC'))

/** A priority in words or as a number where 1 is the most: "High", "p1", "!!!", 高. */
export function priorityOf(word: string): Priority | null {
  const w = plainName(word) || word.trim()
  if (/^(?:!!!|p?1|a|high(?:est)?|urgent|critical|asap|top|must|true|yes|hoch|sehr hoch|dringend|haute?|elevee?|alta?|urgente|muy alta|hoog|hog|hoy|wysoki|\u9ad8|\u7d27\u6025|\u7dca\u6025|\ub192\uc74c|\uae34\uae09|\u0432\u044b\u0441\u043e\u043a\u0438\u0439)$/.test(w)) return 'high'
  if (/^(?:!!|p?2|b|medium|important|mittel|moyenne?|media|medio|gemiddeld|medel|middels|sredni|\u4e2d|\uc911\uac04|\ubcf4\ud1b5|\u0441\u0440\u0435\u0434\u043d\u0438\u0439)$/.test(w)) return 'medium'
  if (/^(?:!|p?3|c|low(?:est)?|minor|niedrig|gering|basse?|faible|baja?|baixa|bassa|laag|lag|lav|niski|\u4f4e|\ub0ae\uc74c|\u043d\u0438\u0437\u043a\u0438\u0439)$/.test(w)) return 'low'
  return null
}
