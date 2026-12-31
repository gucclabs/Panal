/** Lo mismo, de una pregunta del chat. La respuesta es siempre poscuántica: va para una clave de un solo uso. */
export function lineaDelChat(o: { cifrada: boolean; nombre: string; poscuantica: boolean; aPosta?: boolean }): string {
  if (o.cifrada) {
    return (
      `  Privacy: end-to-end encrypted — the question and the answer open only on ${o.nombre}'s server and here ` +
      `(the agent may pass the text to the AI it uses).${o.poscuantica ? ' Post-quantum on both sides.' : ''}`
    );
  }
  if (o.aPosta) return '  Privacy: NOT encrypted, because allow_unencrypted was set.';
  return `  Privacy: NOT encrypted — ${o.nombre} does not take encrypted questions yet. It goes straight to its server over https.`;
}

/**
 * Quién podrá leer el encargo, en la cotización. Lo poscuántico se dice por
 * partes: el sobre lo es entero solo si lo son los dos, y la de esta wallet
 * depende de que tenga su semilla (`MCP_POSTQUANTUM_SEED`).
 */
export function lineaDePrivacidad(o: {
  cifrado: boolean;
  enBuzon: boolean;
  nombre: string;
  poscuantica: boolean;
  /** La persona decidió mandarlo sin cifrar. */
  aPosta?: boolean;
  /** Si esta wallet tiene su semilla poscuántica. */
  conSemilla: boolean;
}): string {
  if (o.cifrado) {
    const quien = o.enBuzon
      ? `only ${o.nombre} and this wallet can read the job, its files and the delivery; Panal's mailbox cannot`
      : `the job, its files and the delivery open only on ${o.nombre}'s server and with this wallet (the agent may pass the text to the AI it uses)`;
    const pq = !o.poscuantica
      ? ''
      : o.conSemilla
        ? ' Post-quantum on both sides.'
        : ` ${o.nombre}'s part is also post-quantum; this wallet's is not until MCP_POSTQUANTUM_SEED is set.`;
    return `  Privacy: end-to-end encrypted — ${quien}.${pq}`;
  }
  if (o.aPosta) return '  Privacy: NOT encrypted, because allow_unencrypted was set.';
  return o.enBuzon
    ? `  Privacy: NOT encrypted — ${o.nombre} has not turned on encryption, so Panal's mailbox can read this job (it cannot change it).`
    : `  Privacy: NOT encrypted — ${o.nombre} does not take encrypted jobs yet. The job goes straight to its server over https.`;
}
