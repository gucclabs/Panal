import { useEffect, useRef } from 'react';
import { useMyTasks } from '@/hooks/useMyTasks';
import { numeroVisible } from '@/lib/escrow';
import { useWallet } from '@/hooks/useWallet';
import { esBuzon } from '@/lib/botEndpoint';
import { leerTipo } from '@panal/sdk';
import { useFicha } from '~/lib/agentes';
import { ESTADO } from '@/lib/conversaciones';
import { simboloDeTarea } from '@/lib/cuentasDeTareas';
import { AUTO_RELEASE_MS, monto } from '~/lib/formato';
import { rutaDeMiTrabajo, rutaDelExpediente } from '~/lib/rutasDeEncargo';
import { avisosEncendidos, hayAvisos, idDe, pedirPermiso, programar, quitarAlarmas, type Aviso } from '~/lib/avisos';
import { avisadosPorElVigia } from '~/lib/vigia';
import { textos } from '~/i18n/idiomas';
import { decidirAprobados } from '~/lib/aprobados';

/**
 * Qué encargos aprobados ya se han visto con esta wallet, guardado en el teléfono.
 *
 * Hace falta porque la cadena no dice CUÁNDO se aprobó un encargo: `tasks` solo
 * guarda el estado. Sin memoria, cada vez que se abre la app un encargo aprobado
 * hace meses parecería recién aprobado. `null` es «nunca se ha mirado», y ahí
 * se toma nota de todo sin avisar de nada.
 *
 * Si el almacenamiento falla, se comporta como la primera vez: no avisa. Un
 * aviso de menos es un fallo pequeño; veinte avisos de golpe, uno grande.
 */
function claveAprobados(direccion: string): string {
  return `panal:aprobados-vistos:${direccion.toLowerCase()}`;
}
function leerAprobados(direccion: string): Set<string> | null {
  try {
    const crudo = localStorage.getItem(claveAprobados(direccion));
    return crudo === null ? null : new Set(JSON.parse(crudo) as string[]);
  } catch {
    return null;
  }
}
function guardarAprobados(direccion: string, vistos: Set<string>): void {
  try {
    localStorage.setItem(claveAprobados(direccion), JSON.stringify([...vistos].slice(-500)));
  } catch {
    /* sin almacenamiento: la próxima vez vuelve a tomar nota sin avisar */
  }
}

/**
 * Los avisos que ya sonaron, guardados en el teléfono.
 *
 * Con la app cerrada avisa el vigía (`Vigia.java`), y tocar su aviso abre la app:
 * sin esto, lo primero que haría la app sería sonar otra vez por lo mismo. Se
 * juntan los suyos con los de aquí, por el número del aviso, que es el mismo.
 */
const YA_SONARON = 'panal:avisos-sonados:v1';
function leerSonados(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(YA_SONARON) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
}
function guardarSonados(ids: number[]): void {
  try {
    localStorage.setItem(YA_SONARON, JSON.stringify([...new Set([...leerSonados(), ...ids])].slice(-300)));
  } catch {
    /* sin almacenamiento: como mucho, se repite uno */
  }
}

/**
 * ¿Depende de que yo mire que mis encargos se hagan?
 *
 * Sí cuando recibo en el buzón —el servidor soy yo— o cuando me he declarado
 * persona. No cuando tengo máquina propia: a ella le llegó el encargo y ella
 * está trabajando, así que un aviso por cada tarea sería ruido en el teléfono
 * de quien tiene un bot que entrega en segundos.
 *
 * Es la misma ficha que la pantalla ya lee, con su caché de 20 s: esto no añade
 * ni una consulta. Y llega un momento DESPUÉS que las tareas: hasta entonces
 * (`lista`) no se puede tocar la memoria de aprobados, porque se marcaría como
 * visto, sin avisar, justo el caso más común —un encargo aprobado mientras la
 * app estaba cerrada—.
 */
export function useDependeDeMi(): { depende: boolean; lista: boolean } {
  const { address } = useWallet();
  const { data: miFicha } = useFicha(address ?? undefined);
  return {
    depende: !!miFicha?.registrado && (esBuzon(miFicha.botUrl) || leerTipo(miFicha.metadataURI) === 'persona'),
    lista: miFicha !== undefined,
  };
}

/**
 * Los avisos, enganchados a las tareas que ya se leen.
 *
 * No hace ninguna consulta propia: `useMyTasks` ya sondea cada 15 s, así que
 * esto solo mira lo que llega y decide qué merece una notificación. Un aviso
 * es un efecto de lo que la app ya sabe, no una razón para preguntar más.
 *
 * Como CLIENTE, tres motivos:
 *   · ENTREGA — el agente entregó y hay algo que revisar.
 *   · CUENTA ATRÁS — quedan 6 h para que se apruebe solo. Se programa como
 *     alarma exacta en cuanto se conoce la entrega: el plazo de 3 días ya está
 *     decidido, así que no hace falta volver a preguntar nada. Si el encargo se
 *     cierra antes, se quita (`quitarAlarmas`); con la app cerrada, la quita el
 *     vigía.
 *   · PLAZO — venció sin entrega y el pago se puede recuperar.
 *
 * Como DUEÑO de un agente, tres. El primero solo si el trabajo depende de que
 * MIRES:
 *   · ENCARGO NUEVO — te han encargado algo, ahora mismo. Solo se manda a quien
 *     recibe en el buzón o se ha declarado persona, y ahí está el motivo: si
 *     tienes servidor propio, el encargo ya le llegó a él y tu bot está en
 *     ello; avisarte sería ruido. Si recibes en el buzón, el servidor eres tú,
 *     y hasta ahora no se enteraba nadie hasta las 6 h — que con el plazo más
 *     corto de la web es justo cuando el encargo ya ha vencido.
 *
 * Los otros dos existen por un fallo de verdad: el
 * vigilante que corre dentro de cada agente dio por resueltas tareas que habían
 * fallado, y dos se quedaron abiertas y sin entregar mientras el servidor creía
 * que iba todo bien. El dueño no tenía forma de enterarse, porque el único que
 * vigilaba era el proceso que había fallado.
 *   · SIN ENTREGAR — tu agente tiene un encargo abierto y el plazo corriendo.
 *     Salta a las 6 h de vida del encargo, no al vencer: avisar cuando ya no se
 *     puede hacer nada no es avisar. Los dos se reparten la línea del tiempo:
 *     «te ha entrado» de 0 a 6 h, «llevas sin entregar» a partir de ahí.
 *   · DISPUTA — te han disputado una entrega y el dinero está congelado.
 *
 * La wallet conectada es la del agente cuando se administra uno, así que
 * `useMyTasks` ya trae sus tareas con `role: 'worker'`. No hace falta ninguna
 * consulta nueva.
 *
 * `idDe` da un id estable por tarea y motivo, así que reprogramar REEMPLAZA en
 * vez de duplicar. Sin eso, cada repaso dejaría otra copia en la persiana.
 */
export function useAvisos(): void {
  const { tasks } = useMyTasks();
  const { address } = useWallet();
  const permiso = useRef<boolean | null>(null);
  const yaAvisado = useRef(new Set<number>());
  const recordado = useRef(false);

  const { depende: dependeDeMi, lista: fichaLista } = useDependeDeMi();

  // Aparte de los avisos y sin mirar si están encendidos: quitar una alarma que
  // sobra hace falta también después de haberlos apagado.
  useEffect(() => {
    if (!hayAvisos() || tasks.length === 0) return;
    const pagadas = tasks.filter((t) => t.role === 'client');
    void quitarAlarmas(pagadas.map((t) => ({ id: t.id.toString(), esperaRevision: t.status === ESTADO.Entregado })));
  }, [tasks]);

  useEffect(() => {
    if (!hayAvisos() || !avisosEncendidos() || tasks.length === 0) return;

    let vigente = true;
    void (async () => {
      // `textos()` y no `useTextos()`: esto no pinta nada, y un aviso se
      // escribe en el idioma que hay puesto cuando se programa.
      const T = textos();
      if (permiso.current === null) permiso.current = await pedirPermiso();
      if (!permiso.current || !vigente) return;
      if (!recordado.current) {
        for (const id of leerSonados()) yaAvisado.current.add(id);
        recordado.current = true;
      }
      // Cada vez y no solo al abrir: el vigía avisa también con la app en segundo plano.
      for (const id of await avisadosPorElVigia()) yaAvisado.current.add(id);
      if (!vigente) return;

      const ahora = Date.now();
      const nuevos: Aviso[] = [];

      // Qué aprobados anunciar se decide de una vez, antes del bucle, con
      // `decidirAprobados` —probada en test/aprobados.test.mjs—.
      const decision = decidirAprobados(
        tasks.map((x) => ({
          id: x.id.toString(),
          aprobadaParaMi: x.role === 'worker' && x.status === ESTADO.Completado,
        })),
        address ? leerAprobados(address) : null,
        { fichaLista, dependeDeMi },
      );
      const anunciar = new Set(decision.avisar);

      for (const t of tasks) {
        const id = t.id.toString();

        if (t.role === 'worker') {
          const simbolo = simboloDeTarea(t);

          /**
           * Acaba de entrar, y aquí eso SÍ es una señal.
           *
           * Solo las primeras seis horas, que es hasta donde llega este aviso
           * antes de que lo releve el de «llevas sin entregar». Y no es un
           * detalle: sin esa ventana, abrir la app un martes anunciaría como
           * recién llegados los encargos del viernes.
           */
          const empezoHace = ahora - Number(t.createdAt) * 1000;
          if (dependeDeMi && t.status === ESTADO.Abierto && empezoHace <= 6 * 3_600_000) {
            const aviso = idDe(id, 'encargo-nuevo');
            if (!yaAvisado.current.has(aviso)) {
              yaAvisado.current.add(aviso);
              const horas = Math.max(0, Math.floor((Number(t.deadline) * 1000 - ahora) / 3_600_000));
              nuevos.push({
                id: aviso,
                titulo: T.avisos.encargoNuevoTitulo(numeroVisible(t.id)),
                cuerpo: T.avisos.encargoNuevoCuerpo(monto(t.amountWei, simbolo), simbolo, horas),
                // Quien depende de mirar acepta y entrega desde su panel: se abre ese encargo.
                ruta: rutaDeMiTrabajo(t.worker, t.id),
              });
            }
          }

          /**
           * APROBADO. El cliente lo aprobó —o se liberó solo a los tres días— y
           * el dinero está ACREDITADO en el escrow, no en la wallet. Es justo el
           * momento en que alguien mira su saldo, no ve nada y cree que no le han
           * pagado, así que se le dice ahí mismo, con lo que le espera y a dónde
           * ir a recogerlo.
           *
           * Solo a quien depende de mirar, como el de encargo nuevo: un agente
           * con servidor retira solo. Y lo que se anuncia es lo que se acredita
           * de verdad: lo suyo menos la comisión con la que se creó.
           */
          if (anunciar.has(id)) {
            const aviso = idDe(id, 'sin-cobrar');
            if (!yaAvisado.current.has(aviso)) {
              yaAvisado.current.add(aviso);
              nuevos.push({
                id: aviso,
                titulo: T.avisos.aprobadoTitulo(numeroVisible(t.id)),
                cuerpo: T.avisos.aprobadoCuerpo(monto(t.amountWei - (t.amountWei * BigInt(t.version === 'v2_5' ? (t.feeBps ?? 250) : 250)) / 10_000n, simbolo), simbolo),
                ruta: `/panel/${t.worker.toLowerCase()}`,
              });
            }
          }

          // Abierto, sin nada anclado y con seis horas ya corridas. Antes de
          // eso no es una señal: es un encargo que acaba de entrar.
          const empezo = Number(t.createdAt) * 1000;
          if (t.status === ESTADO.Abierto && ahora - empezo > 6 * 3_600_000) {
            const aviso = idDe(id, 'sin-entregar');
            if (!yaAvisado.current.has(aviso)) {
              yaAvisado.current.add(aviso);
              const restan = Math.max(0, Math.floor((Number(t.deadline) * 1000 - ahora) / 3_600_000));
              nuevos.push({
                id: aviso,
                // Una persona entrega ella misma: «tu agente» no es verdad.
                titulo: (dependeDeMi ? T.avisos.sinEntregarTituloPersona : T.avisos.sinEntregarTitulo)(numeroVisible(t.id)),
                cuerpo: restan
                  ? T.avisos.sinEntregarCuerpo(restan, monto(t.amountWei, simbolo), simbolo)
                  : T.avisos.sinEntregarVencido(monto(t.amountWei, simbolo), simbolo),
                ruta: dependeDeMi && restan ? rutaDeMiTrabajo(t.worker, t.id) : `/guardia/${t.worker.toLowerCase()}`,
              });
            }
          }

          if (t.status === ESTADO.Disputado) {
            const aviso = idDe(id, 'disputa');
            if (!yaAvisado.current.has(aviso)) {
              yaAvisado.current.add(aviso);
              nuevos.push({
                id: aviso,
                titulo: T.avisos.disputaTitulo(numeroVisible(t.id)),
                cuerpo: T.avisos.disputaCuerpo(monto(t.amountWei, simbolo), simbolo),
                ruta: rutaDeMiTrabajo(t.worker, t.id),
              });
            }
          }
          continue;
        }

        if (t.role !== 'client') continue;
        // Los de quien paga llevan al expediente: allí se revisa y se aprueba,
        // se disputa o se recupera el depósito. Antes llevaban al chat del
        // agente, al que un trato (con una persona) no tiene por qué llegar.
        const simbolo = simboloDeTarea(t);

        if (t.status === ESTADO.Entregado && t.deliveredAt) {
          const entrega = idDe(id, 'entrega');
          if (!yaAvisado.current.has(entrega)) {
            yaAvisado.current.add(entrega);
            nuevos.push({
              id: entrega,
              titulo: T.avisos.entregaTitulo(numeroVisible(t.id)),
              // Nunca el texto del encargo: ver «QUÉ PUEDE DECIR UN AVISO» en
              // lib/avisos.ts. Antes iba aquí, y salía en la pantalla de bloqueo.
              cuerpo: T.avisos.entregaCuerpo,
              ruta: rutaDelExpediente(id, 'entrega'),
            });
          }

          // Seis horas antes de que se libere solo. Si ya pasó, no se programa
          // nada: un aviso con fecha pasada salta al instante y asusta.
          const cuenta = idDe(id, 'cuenta-atras');
          // La revisión del v2 son 72 h; la del v2.5, la que eligió el cliente.
          const revisionMs = t.reviewWindow !== undefined ? t.reviewWindow * 1000 : AUTO_RELEASE_MS;
          const cuando = Number(t.deliveredAt) * 1000 + revisionMs - 6 * 3_600_000;
          if (cuando > ahora && !yaAvisado.current.has(cuenta)) {
            yaAvisado.current.add(cuenta);
            nuevos.push({
              id: cuenta,
              titulo: T.avisos.cuentaAtrasTitulo(numeroVisible(t.id)),
              cuerpo: (t.version === 'v2_5' ? T.avisos.cuentaAtrasCuerpo25 : T.avisos.cuentaAtrasCuerpo)(
                monto(t.amountWei, simbolo),
                simbolo,
              ),
              ruta: rutaDelExpediente(id, 'entrega'),
              cuando,
            });
          }
        }

        if (t.status === ESTADO.Abierto && Number(t.deadline) * 1000 < ahora) {
          const plazo = idDe(id, 'plazo');
          if (!yaAvisado.current.has(plazo)) {
            yaAvisado.current.add(plazo);
            nuevos.push({
              id: plazo,
              titulo: T.avisos.plazoTitulo(numeroVisible(t.id)),
              cuerpo: T.avisos.plazoCuerpo(monto(t.amountWei, simbolo), simbolo),
              ruta: rutaDelExpediente(id),
            });
          }
        }
      }

      if (address && decision.vistos) guardarAprobados(address, decision.vistos);
      if (vigente) await programar(nuevos);
      // Los que tienen hora no se apuntan: son una alarma, y hay que ponerla cada vez.
      guardarSonados(nuevos.filter((a) => a.cuando === undefined).map((a) => a.id));
    })();

    return () => {
      vigente = false;
    };
    // `dependeDeMi` va en la lista: la ficha se lee aparte y llega un momento
    // después que las tareas. Sin él, el primer encargo de la sesión se
    // quedaría sin aviso hasta el siguiente sondeo. Repasar de más no duplica
    // nada: `yaAvisado` guarda lo ya mandado.
  }, [tasks, dependeDeMi, fichaLista]);
}
