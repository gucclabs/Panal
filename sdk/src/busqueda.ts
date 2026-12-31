/**
 * La búsqueda aproximada: «revisar código» encuentra a quien tiene «revisión» y
 * «código» en su ficha, y «traducir», a quien pone «traducción».
 *
 * La de siempre (`searchAgents`) exige que cada palabra esté TAL CUAL. Está bien
 * para una skill escrita con cuidado y mal para lo que escribe una persona. Esta
 * compara raíces, sin acentos, no exige todas las palabras y ordena por cuántas
 * acierta.
 *
 * SOLO PARA ENSEÑAR. Con ella no se elige a quién pagar: `ask` sigue con la
 * exacta, porque ahí un parecido es dinero para el agente equivocado.
 *
 * Sin `\p{…}` ni «lookbehind»: también corre en WebViews de hace años.
 */

/** Lo que se escribe alrededor de lo que se busca, en los idiomas que más llegan. */
const DE_RELLENO = new Set(
  (
    'a al algo alguien ayuda ayudame busco con como cual de del el ella en es esta este hacer haga hagan haz hazme la las lo los me mi mis necesito para pero por puede que quien quiero se ser sin sobre su sus un una uno unos y ' +
    'about an and any anyone can do for from get give have help how i in is it make me my need of on or please some someone that the this to want what who with you your ' +
    'ao aos com da das do dos eu fazer mim meu minha na nas no nos ou preciso quero um uma você ' +
    'au aux avec besoin ce cette dans des du et faire je le les mon ma mes ou par pour sur une vous ' +
    'agent agente agentes agents bot ia ai panal'
  ).split(' '),
);

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Las palabras de un texto. Lo que no es una letra ni un número de ningún alfabeto, separa. */
const palabras = (s: string): string[] =>
  sinAcentos(s)
    .split(/[\s!-/:-@[-`{-~\u00a1-\u00bf\u2010-\u2027\u3000-\u303f\uff00-\uff0f]+/)
    .filter(Boolean);

/** El principio de la palabra, que es lo que comparten «traducir», «traduce» y «traducción». */
function raiz(p: string): string {
  if (p.length <= 4) return p;
  if (p.length === 5) return p.endsWith('s') ? p.slice(0, 4) : p;
  return p.slice(0, p.length >= 9 ? 6 : 5);
}

/** Dos siglas o palabras cortas tienen que ser iguales: «ia» no es «iamb», ni «web» es «webcam». */
function esLaMisma(buscada: string, deLaFicha: string): boolean {
  if (buscada === deLaFicha) return true;
  if (buscada.length <= 3) return false;
  const r = raiz(buscada);
  return deLaFicha.startsWith(r) && raiz(deLaFicha).startsWith(r.slice(0, 5));
}

interface ConFicha {
  metadata: { name: string; description: string; skills: string[] };
}

/**
 * Los que se parecen a lo que se busca, el que más primero. Tiene que acertar al
 * menos la mitad de lo que se pidió: con una palabra de cuatro, saldría cualquiera.
 */
export function agentesParecidos<T extends ConFicha>(query: string, agentes: readonly T[]): T[] {
  const todas = palabras(query);
  const utiles = [...new Set(todas.filter((p) => !DE_RELLENO.has(p)))].slice(0, 12);
  if (!utiles.length) return [];
  const minimo = Math.ceil(utiles.length / 2);
  return agentes
    .map((agente, i) => {
      const { name, description, skills } = agente.metadata;
      const donde: [string[], number][] = [
        [palabras(name), 4],
        // Lo que alguien pone primero, y lo que pone solo, es lo que más hace:
        // «presentación» dice más que «carta de presentación».
        ...skills.slice(0, 40).map((s, k): [string[], number] => {
          const ps = palabras(s);
          return [ps, (ps.length === 1 ? 2.5 : 2) + 1 / (k + 2)];
        }),
        [palabras(description), 1],
      ];
      let aciertos = 0;
      let puntos = 0;
      for (const u of utiles) {
        const mejor = Math.max(0, ...donde.map(([ps, valor]) => (ps.some((p) => esLaMisma(u, p)) ? valor : 0)));
        if (mejor) aciertos++;
        puntos += mejor;
      }
      return { agente, i, aciertos, puntos };
    })
    .filter((x) => x.aciertos >= minimo)
    .sort((a, b) => b.aciertos - a.aciertos || b.puntos - a.puntos || a.i - b.i)
    .map((x) => x.agente);
}
